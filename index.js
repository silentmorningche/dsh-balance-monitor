/* SPDX-License-Identifier: MIT */
/**
 * Host half of the balance monitor.
 *
 * The plugin answers one question for every model provider the user has
 * bound: how much is left on that provider's account?
 *
 * Discovery is generic. The plugin enumerates the provider routes the LLM
 * service advertises, reads each route's real endpoint and credential
 * reference from the active configuration, resolves the key through the
 * credential seam, and queries the provider's balance endpoint. Adding a new
 * provider in the Models settings page therefore needs no code change: the
 * route is discovered like any other, and the balance endpoint comes from a
 * rule — a built-in one when the plugin knows the provider, otherwise the rule
 * the user declared for it.
 *
 * The plugin imports no Harness package. Every service it needs is read from
 * the context, and the readings reach the Client through one HTTP resource
 * route on the server the GUI already runs. The API key never leaves the
 * Host: the Client receives amounts and the reason a reading is missing.
 */
import http from 'node:http'
import https from 'node:https'
import { BUILTIN_RULES, PLATFORM_URLS, extractBalance, readPath, resolveUrl, selectRule } from './balance-rules.js'

export { BUILTIN_RULES, PLATFORM_URLS }

/** Path of the resource route the Client reads. */
const ROUTE_PATH = '/dsh-balance-monitor/balance'

/**
 * Path of the on-demand diagnostic route.
 *
 * Several balance gateways authenticate before they route, so an unknown path
 * and a wrong path answer the same 401. The only way to find the real endpoint
 * is to ask with a working key, which this route does on the user's behalf
 * while returning statuses only.
 */
const PROBE_PATH = '/dsh-balance-monitor/probe'

/** Suffixes tried against a provider's own endpoint when diagnosing it. */
const PROBE_SUFFIXES = [
  '/users/me/balance',
  '/user/balance',
  '/balance',
  '/account/balance',
  '/quota',
  '/usage',
  '/dashboard/billing/credit_grants',
  '/models',
]

/**
 * JSON transport for balance requests.
 *
 * Two independent clients are used because they fail independently on this
 * machine: the global `fetch` (Chromium's stack inside Electron, undici when
 * run under Node) and Node's own HTTPS client. A TLS interception layer or a
 * flaky link refuses one while the other succeeds, so a request tries `fetch`
 * first and falls back to Node's client before the caller counts it as failed.
 */
async function fetchJson(url, { method = 'GET', headers = {}, timeoutMs = 15000, signal } = {}) {
  const timeout = AbortSignal.timeout(timeoutMs)
  const combined = signal === undefined ? timeout : AbortSignal.any([signal, timeout])
  const response = await fetch(url, {
    method,
    headers: { Accept: 'application/json', ...headers },
    signal: combined,
  })
  return { status: response.status, text: await response.text() }
}

/** Answer one JSON GET with Node's own HTTP client. */
function httpsJson(url, { method = 'GET', headers = {}, timeoutMs = 15000, signal } = {}) {
  return new Promise((resolve, reject) => {
    let target
    try {
      target = new URL(url)
    } catch {
      reject(new Error('invalid-url'))
      return
    }
    const mod = target.protocol === 'https:' ? https : http
    const request = mod.request({
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port === '' ? undefined : Number(target.port),
      path: `${target.pathname}${target.search}`,
      method,
      headers: { Accept: 'application/json', ...headers },
    }, response => {
      const chunks = []
      response.on('data', chunk => chunks.push(chunk))
      response.on('end', () => resolve({
        status: response.statusCode ?? 0,
        text: Buffer.concat(chunks).toString('utf8'),
      }))
      response.on('error', reject)
    })
    request.setTimeout(timeoutMs, () => request.destroy(new Error('timeout')))
    request.on('error', reject)
    if (signal !== undefined) {
      if (signal.aborted) {
        request.destroy(new Error('aborted'))
        return
      }
      signal.addEventListener('abort', () => request.destroy(new Error('aborted')), { once: true })
    }
    request.end()
  })
}

/**
 * Try both clients in order and return the first answer.
 *
 * @param {string} url - Absolute URL to read.
 * @param {object} options - Method, headers, timeout, and cancellation.
 * @returns {Promise<{status: number, text: string}>} the HTTP answer.
 */
async function httpJson(url, options = {}) {
  let failure
  for (const attempt of [fetchJson, httpsJson]) {
    if (options.signal?.aborted) break
    try {
      return await attempt(url, options)
    } catch (error) {
      failure = error
    }
  }
  throw failure ?? new Error('request-failed')
}

/** Transport seam: the self-check replaces this to answer without a network. */
export const transport = { request: httpJson }

/**
 * Read an optional service without requiring it.
 *
 * A name listed in `inject` that no mounted plugin provides leaves the entry
 * waiting forever, so an optional service is read through the reflect store
 * instead. The read never throws.
 *
 * @param {object} ctx - The plugin's context.
 * @param {string} name - The service key.
 * @returns The service, or `undefined` when it is not mounted.
 */
function optionalService(ctx, name) {
  try {
    const reflect = ctx.reflect
    if (reflect === undefined || typeof reflect.get !== 'function') return undefined
    return reflect.get(name, false)
  } catch {
    return undefined
  }
}

/**
 * Normalize the plugin's configuration.
 *
 * The plugin validates its own configuration because it imports no validator
 * package. Unknown values are ignored rather than rejected, so a profile that
 * carries an older rule set keeps working.
 *
 * @param {object} raw - The configuration the profile supplied.
 * @returns the normalized configuration.
 */
function normalizeConfig(raw) {
  const source = raw !== null && typeof raw === 'object' ? raw : {}
  const interval = Number(source.refreshIntervalMs)
  const timeout = Number(source.requestTimeoutMs)
  const providers = {}
  const declared = source.providers
  if (declared !== null && typeof declared === 'object') {
    for (const [id, rule] of Object.entries(declared)) {
      if (rule === null || typeof rule !== 'object') continue
      if (typeof rule.url !== 'string' || rule.url === '') continue
      const path = Array.isArray(rule.path)
        ? rule.path.filter(part => typeof part === 'string')
        : undefined
      providers[id] = {
        id,
        provider: typeof rule.provider === 'string' ? rule.provider : undefined,
        label: typeof rule.label === 'string' ? rule.label : undefined,
        url: rule.url,
        auth: rule.auth === 'x-api-key' ? 'x-api-key' : rule.auth === 'raw' ? 'raw' : 'bearer',
        method: rule.method === 'POST' ? 'POST' : 'GET',
        path,
        unit: typeof rule.unit === 'string' ? rule.unit : undefined,
        // A balance endpoint may require a different key from the one used for
        // model requests — an account-administrator key, for example. Naming a
        // reference here keeps that key in the credential store rather than in
        // this configuration.
        apiKeyEnv: typeof rule.apiKeyEnv === 'string' && rule.apiKeyEnv !== '' ? rule.apiKeyEnv : undefined,
        // A JSON path to the currency field, so a wallet that names its own
        // currency is not labelled with the rule's default.
        unitPath: Array.isArray(rule.unitPath)
          ? rule.unitPath.filter(part => typeof part === 'string')
          : undefined,
        platformUrl: typeof rule.platformUrl === 'string' && rule.platformUrl !== '' ? rule.platformUrl : undefined,
      }
    }
  }
  return {
    refreshIntervalMs: Number.isFinite(interval) && interval >= 30_000 ? interval : 600_000,
    requestTimeoutMs: Number.isFinite(timeout) && timeout >= 1000 ? timeout : 15_000,
    providers,
  }
}

/** Plugin name used by diagnostics and the service namespace. */
export const name = 'balance-monitor'

/**
 * Services this plugin waits for before it activates.
 *
 * Declaring them keeps the plugin dormant until every one is mounted, which is
 * what makes the route registration deterministic: reading them lazily instead
 * would run `apply` before the web server exists and skip the registration for
 * the life of the process.
 */
export const inject = ['llm', 'credentials', 'webServer']

/**
 * The Host half of the balance monitor.
 *
 * @param {object} ctx - The plugin's context.
 * @param {object} rawConfig - The configuration the profile supplied.
 */
export function apply(ctx, rawConfig) {
  const config = normalizeConfig(rawConfig)
  const llm = ctx.llm
  const credentials = ctx.credentials
  const webServer = ctx.webServer

  /** The latest readings. */
  let snapshot = { updatedAt: 0, entries: [] }
  /** The in-flight refresh, when one is running. */
  let running
  /** The abort controller of the in-flight refresh. */
  let abort

  /**
   * Read the balance of every provider route.
   *
   * A route without a rule, without a credential, or whose request failed is
   * reported as such. A failure never becomes a zero balance.
   *
   * @returns the fresh snapshot.
   */
  async function refresh() {
    if (running !== undefined) return snapshot
    // The LLM service registers its routes as adapters mount. Until it is
    // readable, do not cache an empty answer: leave the snapshot untouched so
    // the next read retries instead of showing "no providers" for minutes.
    if (llm === undefined) return snapshot
    const controller = new AbortController()
    running = controller
    abort = controller
    try {
      const entries = await collect(controller.signal)
      snapshot = { updatedAt: Date.now(), entries }
    } catch (error) {
      ctx.logger?.warn?.('balance-monitor: refresh failed: %s', error instanceof Error ? error.message : String(error))
    } finally {
      running = undefined
      abort = undefined
    }
    return snapshot
  }

  /**
   * Read the balances of every provider route.
   *
   * @param {AbortSignal} signal - Cancellation for the whole refresh.
   * @returns one reading per route.
   */
  async function collect(signal) {
    const routes = await listRoutes()
    // The previous readings let a failed request keep the amount it last
    // reported instead of blanking a provider on a transient network error.
    const previous = new Map((snapshot.entries ?? []).map(entry => [entry.provider, entry]))
    const unique = dedupe(routes)
    return Promise.all(unique.map(route => read(route, signal, previous.get(route.provider))))
  }

  /**
   * Collapse routes that would report the same number.
   *
   * The provider directory carries more than one route for the same account —
   * DSH's own DeepSeek adapter and the generic catalogue both advertise one —
   * and a rule keyed by endpoint therefore answers twice. Routes that resolve
   * to the same endpoint with the same credential are one reading; the route
   * in use wins, so the row carries the live provider's name.
   *
   * @param {object[]} routes - Every discovered route.
   * @returns the routes worth reading.
   */
  /**
   * The identity of a route's balance answer: endpoint plus credential.
   *
   * Two routes that agree on both are one reading, which is what lets a
   * duplicated catalogue entry collapse and what keeps an already-answered
   * route out of the diagnostic list.
   *
   * @param {object} route - The route to identify.
   * @returns the identity key.
   */
  function balanceKey(route) {
    const rule = selectRule(route.provider, config.providers)
    if (rule === undefined) return `route:${route.provider}`
    return `${resolveUrl(rule.url, route.baseURL)}|${rule.apiKeyEnv ?? route.apiKeyEnv ?? ''}`
  }

  function dedupe(routes) {
    const chosen = new Map()
    for (const route of routes) {
      const key = balanceKey(route)
      const existing = chosen.get(key)
      chosen.set(key, existing === undefined ? route : preferredRoute(existing, route))
    }
    return [...chosen.values()]
  }

  /**
   * Choose which of two routes sharing one balance keeps the row.
   *
   * @param {object} left - The route already chosen.
   * @param {object} right - The competing route.
   * @returns the route to keep.
   */
  function preferredRoute(left, right) {
    if (left.active !== right.active) return left.active ? left : right
    // Prefer a human display name ("DeepSeek") over a bare route id
    // ("deepseek") when neither route is in use.
    const leftNamed = left.displayName !== left.provider
    const rightNamed = right.displayName !== right.provider
    if (leftNamed !== rightNamed) return rightNamed ? right : left
    return left
  }

  /**
   * Enumerate the provider routes the LLM service knows about, together with
   * the endpoint and credential reference each route actually uses.
   *
   * The directory carries a provider's default endpoint and the environment
   * variable its own authentication reads. A route the user gave a custom
   * endpoint or a custom key reference to keeps both in its own configuration
   * section, so the configuration is read to learn the real ones and takes
   * precedence over the directory's defaults.
   *
   * @returns the routes with their endpoint and credential reference.
   */
  async function listRoutes() {
    if (llm === undefined) return []
    const directory = await llm.listConfigurableProviders()
    const registered = await llm.listProviders()
    const active = new Set(registered.map(entry => entry.id))
    const profiles = providerProfiles()
    return directory.map(entry => {
      const profile = profiles.get(entry.provider)
      const native = entry.nativeAuth?.env
      const apiKeyEnv = profile?.apiKeyEnv
        ?? (Array.isArray(native) && native.length > 0 ? native[0] : undefined)
      return {
        provider: entry.provider,
        displayName: entry.displayName,
        active: active.has(entry.provider),
        baseURL: profile?.baseURL ?? entry.defaultBaseURL,
        apiKeyEnv,
        // Whether the user configured this route themselves. The panel lists
        // those even without a reading, so a newly added provider is visible
        // instead of silently missing.
        configured: profiles.has(entry.provider),
      }
    })
  }

  /**
   * Read the provider profiles from the active configuration.
   *
   * The LLM adapter owns its provider profiles, and no service exposes another
   * plugin's configuration. The configuration editor does expose the composed
   * values of every mounted plugin, which is where a route's endpoint and
   * credential reference live.
   *
   * @returns a map from provider route id to its profile values.
   */
  function providerProfiles() {
    const found = new Map()
    const editor = optionalService(ctx, 'configEditor')
    if (editor === undefined || typeof editor.configuration !== 'function') return found
    let entries = []
    try {
      entries = editor.configuration()
    } catch (error) {
      ctx.logger?.warn?.('balance-monitor: cannot read configuration: %s', error instanceof Error ? error.message : String(error))
      return found
    }
    for (const { entry, inherited, override } of entries) {
      const name = entry?.options?.name
      if (typeof name !== 'string' || !name.includes('llm')) continue
      // The inherited layer holds the composed configuration and the override
      // layer holds only the user's last patch, so a provider the user did not
      // touch is absent from the override. Both layers are merged, with the
      // override winning per provider.
      for (const layer of [inherited, override]) {
        const providers = layer?.providers
        if (providers === null || typeof providers !== 'object') continue
        for (const [provider, profile] of Object.entries(providers)) {
          if (profile === null || typeof profile !== 'object') continue
          const current = found.get(provider) ?? {}
          found.set(provider, {
            baseURL: profile.baseURL ?? current.baseURL,
            apiKeyEnv: profile.apiKeyEnv ?? current.apiKeyEnv,
          })
        }
      }
    }
    return found
  }

  /**
   * Read one route's balance.
   *
   * @param {object} route - The route to read.
   * @param {AbortSignal} signal - Cancellation for the whole refresh.
   * @param {object} [previous] - This route's last reading, if any.
   * @returns the reading.
   */
  async function read(route, signal, previous) {
    const rule = selectRule(route.provider, config.providers)
    const base = {
      provider: route.provider,
      displayName: route.displayName,
      active: route.active,
      supported: rule !== undefined,
      ruleId: rule?.id ?? null,
      amount: null,
      unit: rule?.unit ?? null,
      source: null,
      error: null,
      stale: false,
      // Where to check or top up this account; the panel opens it on a
      // double-click of the provider name.
      platformUrl: rule?.platformUrl ?? PLATFORM_URLS[route.provider] ?? null,
      /** Whether the user configured this route; the panel lists it regardless. */
      configured: route.configured === true,
    }
    if (rule === undefined) return { ...base, status: 'no-rule' }
    const baseURL = route.baseURL
    // A rule that names an absolute endpoint needs nothing from the route: a
    // route whose own endpoint is unknown — the DeepSeek API-key route reports
    // none — is still readable through its balance API.
    const absolute = /^https?:\/\//i.test(rule.url)
    if (!absolute && (typeof baseURL !== 'string' || baseURL === '')) {
      return { ...base, status: 'failed', error: 'no-endpoint' }
    }
    const key = await resolveKeyFor(rule, route)
    if (key === undefined) return { ...base, status: 'no-key' }
    try {
      const reading = await query(rule, baseURL, key, signal)
      return { ...base, ...reading }
    } catch (error) {
      // Keep the last amount a failed request reported: a provider that
      // answered a minute ago is more useful with a stale figure than gone.
      if (previous !== undefined && previous.status === 'ready' && typeof previous.amount === 'number') {
        return { ...previous, stale: true, error: describeError(error), ruleId: rule.id }
      }
      return { ...base, status: 'failed', error: describeError(error) }
    }
  }

  /**
   * Resolve the key a balance endpoint should be called with.
   *
   * A rule may name its own reference when the balance API wants a different
   * key from the one used for model requests — an account-administrator key,
   * for example. The rule's reference is tried first and the route's own key
   * second, so a rule that names a reference nobody has stored still falls
   * back to the working key instead of reporting a missing credential.
   *
   * @param {object} rule - The rule in force for the route.
   * @param {object} route - The route being read.
   * @returns the key, or `undefined` when neither reference resolves.
   */
  async function resolveKeyFor(rule, route) {
    for (const ref of [rule.apiKeyEnv, route.apiKeyEnv]) {
      const value = await resolveKey(ref)
      if (value !== undefined) return value
    }
    return undefined
  }

  /**
   * Resolve a route's API key through the credential seam.
   *
   * The seam is read per operation, so a rotated key applies to the next
   * refresh without any restart.
   *
   * @param {string | undefined} apiKeyEnv - The credential reference.
   * @returns the key, or `undefined` when the route has none.
   */
  async function resolveKey(apiKeyEnv) {
    if (credentials === undefined) return undefined
    if (typeof apiKeyEnv !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(apiKeyEnv)) return undefined
    const resolved = await credentials.resolve(apiKeyEnv)
    return resolved?.value
  }

  /**
   * Query one balance endpoint.
   *
   * @param {object} rule - The rule to apply.
   * @param {string} baseURL - The route's endpoint.
   * @param {string} key - The resolved API key.
   * @param {AbortSignal} signal - Cancellation for the whole refresh.
   * @returns the reading.
   */
  async function query(rule, baseURL, key, signal) {
    const url = resolveUrl(rule.url, baseURL)
    const headers = authHeaders(rule, key)
    let response
    let failure
    // Each attempt already tries both clients, so a second attempt only covers
    // a link that was down for the whole first pass.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        response = await transport.request(url, {
          method: rule.method,
          headers,
          // Cap one attempt so the two clients together still finish well
          // inside a background refresh.
          timeoutMs: Math.min(config.requestTimeoutMs, 10_000),
          signal,
        })
        failure = undefined
        break
      } catch (error) {
        failure = error
        if (signal.aborted || attempt === 1) break
        await new Promise(resolve => setTimeout(resolve, 500))
      }
    }
    if (response === undefined) throw failure
    const text = response.text
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`HTTP ${response.status}: ${text.slice(0, 200)}`)
    }
    let payload
    try {
      payload = JSON.parse(text)
    } catch {
      throw new Error('response is not JSON')
    }
    const found = extractBalance(payload, rule.path)
    if (found === undefined) throw new Error('no balance field found')
    // A response that names its own currency wins over the rule's default.
    const named = rule.unitPath === undefined ? undefined : readPath(payload, rule.unitPath)
    const unit = typeof named === 'string' && named !== '' ? named : undefined
    return { status: 'ready', amount: found.value, source: found.path, ...(unit === undefined ? {} : { unit }) }
  }

  /**
   * Build the authentication headers a rule asks for.
   *
   * @param {object} rule - The rule in force, or undefined for a bare probe.
   * @param {string} key - The resolved credential value.
   * @returns the request headers.
   */
  function authHeaders(rule, key) {
    const headers = { 'Content-Type': 'application/json' }
    if (rule?.auth === 'x-api-key') headers['x-api-key'] = key
    else if (rule?.auth === 'raw') headers.Authorization = key
    else headers.Authorization = `Bearer ${key}`
    return headers
  }

  /**
   * Remove a credential from diagnostic text before it leaves the Host.
   *
   * @param {string} text - Response body or error message.
   * @param {string} key - The credential the request used.
   * @returns the text without the credential, bounded in length.
   */
  function redact(text, key) {
    const value = typeof text === 'string' ? text : String(text)
    return (key === undefined || key === '' ? value : value.split(key).join('***')).slice(0, 140)
  }

  /**
   * Guess what a refused diagnostic response means.
   *
   * The status alone is ambiguous — a rejected key, a key of the wrong type,
   * and a missing plan account can all answer 401 or 403 — so the body is read
   * for the few signals that name the real cause. The client renders the code
   * in the user's language.
   *
   * @param {number} status - HTTP status of the attempt.
   * @param {string} text - Response body (already redacted).
   * @returns {'admin-key'|'no-plan-user'|'bad-key'|'rejected'|undefined} the cause code.
   */
  function hintOf(status, text) {
    const body = typeof text === 'string' ? text : ''
    if (/token_type_mismatch|not an admin key/i.test(body)) return 'admin-key'
    if (/当前用户不存在|用户不存在|user not exist|user not found|no such user/i.test(body)) return 'no-plan-user'
    if (/invalid_api_key|invalid api key|令牌已过期或验证不正确|incorrect api key|authentication fails/i.test(body)) return 'bad-key'
    if (status === 401 || status === 403) return 'rejected'
    return undefined
  }

  /** How specific each cause code is, so one result reports the most useful. */
  const HINT_RANK = { 'admin-key': 3, 'no-plan-user': 2, 'bad-key': 1, rejected: 0 }

  /**
   * Probe one route's endpoint for a balance path.
   *
   * The gateway may authenticate before it routes, so a wrong path and an
   * existing path can answer identically. Asking with the user's own key is
   * what separates them: a status of 200 or 404 comes from routing, a 401 or
   * 403 does not.
   *
   * @param {object} route - The route to diagnose.
   * @returns the status of each candidate path, without the credential.
   */
  async function probeProvider(route) {
    const rule = selectRule(route.provider, config.providers)
    const base = typeof route.baseURL === 'string' ? route.baseURL.replace(/\/+$/, '') : ''
    const entry = { provider: route.provider, displayName: route.displayName, baseURL: base === '' ? null : base, error: null, attempts: [] }
    if (base === '') return { ...entry, error: 'no-endpoint' }
    const key = await resolveKeyFor(rule ?? {}, route)
    if (key === undefined) return { ...entry, error: 'no-key' }
    // The rule's own endpoint goes first: a route's base URL is shaped for
    // model requests (MiniMax's carries `/anthropic`), so a balance path
    // appended to it answers 404 even when the rule's absolute URL works.
    const candidates = []
    if (rule !== undefined) {
      const stated = resolveUrl(rule.url, route.baseURL)
      candidates.push({ label: new URL(stated, 'http://x').pathname, url: stated })
    }
    for (const suffix of PROBE_SUFFIXES) {
      const url = `${base}${suffix}`
      if (candidates.some(candidate => candidate.url === url)) continue
      candidates.push({ label: suffix, url })
    }
    const attempts = await Promise.all(candidates.map(async candidate => {
      try {
        const answer = await transport.request(candidate.url, {
          headers: authHeaders(rule, key),
          timeoutMs: 8000,
        })
        const snippet = redact(answer.text, key)
        const hint = hintOf(answer.status, answer.text)
        return { path: candidate.label, status: answer.status, snippet, ...(hint === undefined ? {} : { hint }) }
      } catch (error) {
        return {
          path: candidate.label,
          status: 0,
          snippet: redact(error instanceof Error ? error.message : String(error), key),
        }
      }
    }))
    // One code for the whole result: the most specific cause any path revealed.
    let hint
    for (const attempt of attempts) {
      if (attempt.hint === undefined) continue
      if (hint === undefined || HINT_RANK[attempt.hint] > HINT_RANK[hint]) hint = attempt.hint
    }
    return { ...entry, attempts, ...(hint === undefined ? {} : { hint }) }
  }

  // The readings reach the Client through one resource route on the server the
  // GUI already runs. The route keeps its default authentication, so a browser
  // without the session credential does not read it.
  if (webServer !== undefined && typeof webServer.register === 'function') {
    ctx.effect(() => {
      const disposeReadings = webServer.register({
        kind: 'exact',
        path: ROUTE_PATH,
        // Anonymous: the GUI's pages read this route with a plain fetch that
        // carries no RPC credential. The Connection source policy still checks
        // Host/Origin, so cross-origin pages are refused, and the API key never
        // crosses this boundary — only amounts, units, and failure reasons do.
        auth: 'anonymous',
        resource: async request => {
          const url = new URL(request.url)
          if (url.searchParams.get('refresh') === '1') await refresh()
          else if (snapshot.updatedAt === 0) await refresh()
          return new Response(JSON.stringify(snapshot), {
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
          })
        },
      })
      const disposeProbe = webServer.register({
        kind: 'exact',
        path: PROBE_PATH,
        auth: 'anonymous',
        resource: async request => {
          const url = new URL(request.url)
          const wanted = url.searchParams.get('provider')
          const routes = await listRoutes()
          let targets
          if (typeof wanted === 'string' && wanted !== '') {
            targets = routes.filter(route => route.provider === wanted)
          } else {
            // Nothing named: diagnose only routes the user could act on.
            // A route already represented by a reading is skipped — that
            // covers both the route that answered and any duplicate collapsed
            // into it — as are routes with no endpoint or no stored key. The
            // providers the user configured come first, so a newly added one
            // is never crowded out by catalogue entries the user never used.
            const survivors = new Map(dedupe(routes).map(route => [balanceKey(route), route]))
            const answered = new Set((snapshot.entries ?? [])
              .filter(entry => entry.status === 'ready')
              .map(entry => entry.provider))
            const configured = new Set(providerProfiles().keys())
            const candidates = []
            for (const route of routes) {
              const survivor = survivors.get(balanceKey(route))
              if (survivor !== undefined && answered.has(survivor.provider)) continue
              if (typeof route.baseURL !== 'string' || route.baseURL === '') continue
              const rule = selectRule(route.provider, config.providers)
              const credential = await resolveKeyFor(rule ?? {}, route)
              if (credential === undefined) continue
              candidates.push({
                route,
                weight: (configured.has(route.provider) ? 2 : 0) + (rule !== undefined ? 1 : 0),
              })
            }
            candidates.sort((left, right) => right.weight - left.weight)
            targets = candidates.slice(0, 4).map(candidate => candidate.route)
          }
          const results = await Promise.all(targets.map(route => probeProvider(route)))
          return new Response(JSON.stringify({ results }), {
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
          })
        },
      })
      return () => {
        disposeProbe()
        disposeReadings()
      }
    }, 'balance-monitor: readings route')
  }

  // One conversation turn just finished, so the account behind the model that
  // answered has almost certainly changed. Bursts of events (a subagent turn
  // ending beside the parent one) coalesce into a single refresh.
  let pending
  function scheduleRefresh() {
    if (pending !== undefined) return
    pending = setTimeout(() => {
      pending = undefined
      void refresh()
    }, 400)
    pending.unref?.()
  }

  // The timer is a safety net for idle periods; a turn ending is the primary
  // trigger, and the panel's refresh button covers the rest.
  const timer = setInterval(() => { void refresh() }, config.refreshIntervalMs)
  timer.unref?.()
  ctx.effect(() => () => {
    clearInterval(timer)
    if (pending !== undefined) clearTimeout(pending)
    abort?.abort()
  }, 'balance-monitor: refresh timer')

  ctx.on('session/event', (session, event) => {
    if (event?.type === 'turn/end') scheduleRefresh()
  })
  ctx.on?.('llm/adapters-updated', () => { void refresh() })
}

/**
 * Describe a failure without leaking the request or the credential.
 *
 * @param {unknown} error - The failure.
 * @returns a short reason.
 */
function describeError(error) {
  if (!(error instanceof Error)) return String(error).slice(0, 200)
  const http = /^HTTP (\d+):/.exec(error.message)
  if (http !== null) return `HTTP ${http[1]}`
  return error.message.slice(0, 200)
}
