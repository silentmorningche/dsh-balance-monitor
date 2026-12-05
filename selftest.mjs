/* SPDX-License-Identifier: MIT */
/**
 * A self-check for the Host half, runnable without the Harness installed.
 *
 * It mounts the plugin against a fake context: a fake LLM service publishing
 * three provider routes, a fake credential store, and a fake web server that
 * captures the registered route. The check then drives the route and asserts
 * what the Client would receive.
 *
 * Run it with: node selftest.mjs
 */
import { apply, transport } from './index.js'

let failures = 0
function check(name, condition, detail) {
  if (condition) {
    console.log(`  ok   ${name}`)
  } else {
    failures += 1
    console.log(`  FAIL ${name}${detail === undefined ? '' : ` — ${detail}`}`)
  }
}

const ROUTES = [
  {
    provider: 'deepseek-official',
    displayName: 'DeepSeek',
    defaultBaseURL: 'https://api.deepseek.com',
    nativeAuth: { env: ['DEEPSEEK_API_KEY'], oauth: false },
  },
  {
    // The catalogue's own DeepSeek entry: same balance API, same credential.
    // It must collapse into the route above instead of adding a second row.
    provider: 'deepseek',
    displayName: 'deepseek',
    declared: true,
    nativeAuth: { env: ['DEEPSEEK_API_KEY'], oauth: false },
  },
  {
    provider: 'minimax-cn',
    displayName: 'MiniMax',
    defaultBaseURL: 'https://api.minimaxi.com/anthropic',
    nativeAuth: { env: ['MINIMAX_CN_API_KEY'], oauth: false },
  },
  {
    provider: 'moonshotai-cn',
    displayName: 'Moonshot',
    defaultBaseURL: 'https://api.moonshot.cn/v1',
    nativeAuth: { env: ['MOONSHOT_API_KEY'], oauth: false },
  },
  {
    provider: 'my-gateway',
    displayName: 'My gateway',
    defaultBaseURL: 'https://gw.example.com/v1',
    declared: true,
    nativeAuth: { env: ['MY_GATEWAY_API_KEY'], oauth: false },
  },
  {
    provider: 'my-legacy',
    displayName: 'My legacy gateway',
    defaultBaseURL: 'https://legacy.example.com/v1',
    declared: true,
    nativeAuth: { env: ['MY_LEGACY_API_KEY'], oauth: false },
  },
  {
    // A route that reports no endpoint at all: an absolute rule must still work.
    provider: 'no-endpoint',
    displayName: 'No endpoint',
    declared: true,
    nativeAuth: { env: ['NO_ENDPOINT_API_KEY'], oauth: false },
  },
  {
    // Diagnosed only: it has no rule, so it produces no reading, and its
    // endpoint answers 200 for one candidate path and 401 for the rest.
    provider: 'probe-target',
    displayName: 'Probe target',
    defaultBaseURL: 'https://probe.example.com/api/v4',
    declared: true,
    nativeAuth: { env: ['PROBE_TARGET_API_KEY'], oauth: false },
  },
  {
    // A quota plan: the endpoint authenticates with the bare key and answers a
    // business envelope rather than a wallet.
    provider: 'zai-coding-cn',
    displayName: 'Z.ai Coding',
    defaultBaseURL: 'https://open.bigmodel.cn/api/coding/paas/v4',
    declared: true,
    nativeAuth: { env: ['ZAI_CODING_CN_API_KEY'], oauth: false },
  },
]

/** The routes a fake LLM service publishes. */
const ACTIVE = new Set(['deepseek-official', 'minimax-cn', 'moonshotai-cn'])
const llm = {
  async listConfigurableProviders() { return ROUTES },
  async listProviders() {
    return ROUTES.filter(route => ACTIVE.has(route.provider))
      .map(route => ({ id: route.provider, name: route.displayName }))
  },
}

/** The keys the fake credential store holds. */
const KEYS = {
  DEEPSEEK_API_KEY: 'deepseek-secret',
  MINIMAX_CN_API_KEY: 'minimax-secret',
  MOONSHOT_API_KEY: 'moonshot-secret',
  MY_GATEWAY_API_KEY: 'gateway-secret',
  MY_GATEWAY_ADMIN_KEY: 'gateway-admin-secret',
  MY_LEGACY_API_KEY: 'legacy-secret',
  NO_ENDPOINT_API_KEY: 'no-endpoint-secret',
  PROBE_TARGET_API_KEY: 'probe-secret',
  ZAI_CODING_CN_API_KEY: 'zai-secret',
}

const credentials = {
  async resolve(ref) {
    const value = KEYS[ref]
    return value === undefined ? undefined : { value, source: 'file' }
  },
}

/** The routes the plugin registered, keyed by path. */
const registeredRoutes = new Map()
const webServer = {
  register(route) {
    registeredRoutes.set(route.path, route)
    return () => { registeredRoutes.delete(route.path) }
  },
}
const readingsRoute = () => registeredRoutes.get('/dsh-balance-monitor/balance')
const probeRoute = () => registeredRoutes.get('/dsh-balance-monitor/probe')

/** The answers the fake provider endpoints give. */
const RESPONSES = {
  'https://api.deepseek.com/user/balance': {
    is_available: true,
    balance_infos: [{ currency: 'CNY', total_balance: '88.50', granted_balance: '8.50', topped_up_balance: '80.00' }],
  },
  'https://api.minimaxi.com/v1/account/balance': { account: { balance: 42.5 } },
  'https://api.moonshot.cn/v1/users/me/balance': { data: { available_balance: '13.75' } },
  'https://gw.example.com/v1/usage': { quota: { remaining: 7 } },
  'https://legacy.example.com/v1/usage': { balance: 3 },
  'https://no-endpoint.example.com/balance': { total: 11 },
  'https://open.bigmodel.cn/api/monitor/usage/quota/limit': {
    code: 200,
    success: true,
    data: { limits: [{ type: 'TOKENS_LIMIT', percentage: 30, remaining: 70 }] },
  },
}

/** The requests the plugin made. */
const requests = []
transport.request = async (url, init) => {
  requests.push({ url: String(url), headers: init?.headers })
  // The diagnostic target answers like an authenticate-first gateway: one path
  // routes, every other path is rejected before routing.
  const probeBase = 'https://probe.example.com/api/v4'
  if (String(url).startsWith(probeBase)) {
    const path = String(url).slice(probeBase.length)
    if (path === '/models') return { status: 200, text: '{"data":[]}' }
    if (path === '/balance') {
      return {
        status: 403,
        text: '{"error":{"type":"permission_error","code":"token_type_mismatch","message":"api key is not an admin key"}}',
      }
    }
    return { status: 401, text: '{"error":{"code":"401","message":"令牌已过期或验证不正确"}}' }
  }
  const body = RESPONSES[String(url)]
  if (body === undefined) return { status: 404, text: 'not found' }
  return { status: 200, text: JSON.stringify(body) }
}

const handlers = new Map()
const ctx = {
  llm,
  credentials,
  webServer,
  reflect: {
    get(name) {
      if (name !== 'configEditor') return undefined
      // The user's own provider rows, as the configuration editor reports them.
      return {
        configuration: () => [{
          entry: { options: { name: '@deepseek-ai/dsh-llm-pi-ai' } },
          inherited: {
            providers: {
              'my-gateway': { apiKeyEnv: 'MY_GATEWAY_API_KEY' },
              'zai-coding-cn': { apiKeyEnv: 'ZAI_CODING_CN_API_KEY' },
            },
          },
          override: {},
        }],
      }
    },
  },
  logger: { warn() {} },
  effect(fn) { return fn() },
  on(name, fn) {
    const list = handlers.get(name) ?? []
    list.push(fn)
    handlers.set(name, list)
  },
}

console.log('Host half')
apply(ctx, {
  refreshIntervalMs: 300000,
  requestTimeoutMs: 5000,
  providers: {
    'my-gateway': {
      provider: 'my-gateway',
      url: '/usage',
      path: ['quota', 'remaining'],
      unit: 'credits',
      // The balance endpoint wants an account-administrator key, not the key
      // used for model requests.
      apiKeyEnv: 'MY_GATEWAY_ADMIN_KEY',
      platformUrl: 'https://gw.example.com/console',
    },
    'my-legacy': {
      provider: 'my-legacy',
      // Names a reference nobody stored: the route's own key must be used.
      apiKeyEnv: 'MY_LEGACY_ADMIN_KEY',
      url: '/usage',
      path: ['balance'],
      unit: 'credits',
    },
    'no-endpoint': {
      provider: 'no-endpoint',
      // An absolute endpoint, on a route that reports none of its own.
      url: 'https://no-endpoint.example.com/balance',
      path: ['total'],
      unit: 'credits',
    },
  },
})

check('a resource route was registered', readingsRoute() !== undefined)
check('the route path is the one the Client reads', readingsRoute()?.path === '/dsh-balance-monitor/balance', readingsRoute()?.path)
check('the route is anonymous (GUI pages read it without an RPC credential)', readingsRoute()?.auth === 'anonymous')
check('a diagnostic route was registered', probeRoute() !== undefined)

const response = await readingsRoute().resource(new Request('http://127.0.0.1:6781/dsh-balance-monitor/balance'))
const snapshot = await response.json()

check('every route produced a reading', snapshot.entries.length === ROUTES.length - 1, `got ${snapshot.entries?.length} of ${ROUTES.length - 1}`)
const byProvider = Object.fromEntries(snapshot.entries.map(entry => [entry.provider, entry]))

check('the duplicate DeepSeek route collapsed into one row', byProvider['deepseek'] === undefined)
check('the surviving DeepSeek row is the live route', byProvider['deepseek-official']?.active === true)

check('MiniMax read its balance', byProvider['minimax-cn']?.amount === 42.5, JSON.stringify(byProvider['minimax-cn']))
check('DeepSeek read its total balance', byProvider['deepseek-official']?.amount === 88.5, JSON.stringify(byProvider['deepseek-official']))
check('DeepSeek took the currency from the response', byProvider['deepseek-official']?.unit === 'CNY')
check('MiniMax carries its unit', byProvider['minimax-cn']?.unit === 'CNY')
check('Moonshot read a numeric string', byProvider['moonshotai-cn']?.amount === 13.75, JSON.stringify(byProvider['moonshotai-cn']))
check('the user rule reached the gateway', byProvider['my-gateway']?.amount === 7, JSON.stringify(byProvider['my-gateway']))
check('the user rule carried its unit', byProvider['my-gateway']?.unit === 'credits')
check('the fallback rule read its balance', byProvider['my-legacy']?.amount === 3, JSON.stringify(byProvider['my-legacy']))
check('an absolute rule works on a route with no endpoint',
  byProvider['no-endpoint']?.amount === 11, JSON.stringify(byProvider['no-endpoint']))
check('a quota plan reads through a business envelope',
  byProvider['zai-coding-cn']?.status === 'ready', JSON.stringify(byProvider['zai-coding-cn']))
check('a quota reading carries its percentage unit', byProvider['zai-coding-cn']?.unit === '%')
check('a raw-auth rule sends the bare key',
  requests.some(request => request.headers?.Authorization === 'zai-secret'))
check('a known provider carries its console URL',
  byProvider['minimax-cn']?.platformUrl === 'https://platform.minimax.cn/',
  byProvider['minimax-cn']?.platformUrl)
check('a rule can override the console URL',
  byProvider['my-gateway']?.platformUrl === 'https://gw.example.com/console',
  byProvider['my-gateway']?.platformUrl)
check('a configured provider is marked as such',
  byProvider['my-gateway']?.configured === true,
  JSON.stringify(byProvider['my-gateway']?.configured))
check('an untouched catalogue route is not marked configured',
  byProvider['probe-target']?.configured === false,
  JSON.stringify(byProvider['probe-target']?.configured))
check('the gateway route is marked active', byProvider['my-gateway']?.active === false)
check('MiniMax is marked active', byProvider['minimax-cn']?.active === true)

check('the key reached the provider as a bearer token',
  requests.some(r => r.headers?.Authorization === 'Bearer minimax-secret'))
check('a rule can name its own credential reference',
  requests.some(r => r.headers?.Authorization === 'Bearer gateway-admin-secret'))
check('an unstored rule reference falls back to the route key',
  requests.some(r => r.headers?.Authorization === 'Bearer legacy-secret'))
check('the route key is not used when a rule names its own',
  !requests.some(r => r.headers?.Authorization === 'Bearer gateway-secret'))
check('the key never appears in the response body',
  !JSON.stringify(snapshot).includes('minimax-secret'))

const refreshed = await readingsRoute().resource(new Request('http://127.0.0.1:6781/dsh-balance-monitor/balance?refresh=1'))
check('a refresh request succeeds', refreshed.status === 200)

// A dropped connection must keep the last amount rather than blank the badge.
const workingRequest = transport.request
transport.request = async (url, init) => {
  if (String(url).includes('moonshot')) throw new TypeError('fetch failed')
  return workingRequest(url, init)
}
const degraded = await readingsRoute().resource(new Request('http://127.0.0.1:6781/dsh-balance-monitor/balance?refresh=1'))
const degradedByProvider = Object.fromEntries((await degraded.json()).entries.map(entry => [entry.provider, entry]))
const kept = degradedByProvider['moonshotai-cn']
check('a failed refresh keeps the last amount', kept?.amount === 13.75, JSON.stringify(kept))
check('the kept amount is marked stale', kept?.stale === true)
check('the kept reading still reports why it failed', typeof kept?.error === 'string')
check('a stale reading stays renderable', kept?.status === 'ready')

transport.request = workingRequest

// A finished conversation turn refreshes on its own.
const beforeTurn = (await (await readingsRoute().resource(
  new Request('http://127.0.0.1:6781/dsh-balance-monitor/balance'),
)).json()).updatedAt
const requestsBeforeTurn = requests.length
for (const handler of handlers.get('session/event') ?? []) handler({}, { type: 'turn/end' })
await new Promise(resolve => setTimeout(resolve, 1200))
const afterTurn = (await (await readingsRoute().resource(
  new Request('http://127.0.0.1:6781/dsh-balance-monitor/balance'),
)).json()).updatedAt
check('a finished turn triggers a refresh', afterTurn > beforeTurn, `${beforeTurn} -> ${afterTurn}`)
check('the turn refresh re-queried the providers', requests.length > requestsBeforeTurn)

const beforeOther = requests.length
for (const handler of handlers.get('session/event') ?? []) handler({}, { type: 'assistant/message' })
await new Promise(resolve => setTimeout(resolve, 700))
check('other session events do not trigger a refresh', requests.length === beforeOther)

// The diagnostic asks the endpoint with the stored key and reports statuses.
const probeAnswer = await probeRoute().resource(
  new Request('http://127.0.0.1:6781/dsh-balance-monitor/probe?provider=probe-target'),
)
const probeBody = await probeAnswer.json()
const diagnosed = probeBody.results?.[0]
check('the diagnostic reports the working path',
  diagnosed?.attempts?.some(attempt => attempt.status === 200 && attempt.path === '/models'),
  JSON.stringify(diagnosed?.attempts?.map(attempt => [attempt.status, attempt.path])))
check('the diagnostic reports the blocked paths',
  diagnosed?.attempts?.filter(attempt => attempt.status === 401).length === 6,
  String(diagnosed?.attempts?.filter(attempt => attempt.status === 401).length))
check('the diagnostic names a wrong key type', diagnosed?.hint === 'admin-key', diagnosed?.hint)
check('the wrong-key-type hint outranks a bare rejection',
  diagnosed?.attempts?.find(attempt => attempt.path === '/balance')?.hint === 'admin-key',
  JSON.stringify(diagnosed?.attempts?.map(attempt => [attempt.path, attempt.hint])))
check('the diagnostic never returns the key', !JSON.stringify(probeBody).includes('probe-secret'))

// An unnamed diagnostic must skip routes it cannot act on.
const autoProbe = await probeRoute().resource(
  new Request('http://127.0.0.1:6781/dsh-balance-monitor/probe'),
)
const autoBody = await autoProbe.json()
check('an unnamed diagnostic skips routes without a key or endpoint',
  (autoBody.results ?? []).every(result => result.error !== 'no-key' && result.error !== 'no-endpoint'),
  JSON.stringify((autoBody.results ?? []).map(result => [result.provider, result.error])))
check('an unnamed diagnostic targets a diagnosable route',
  (autoBody.results ?? []).some(result => result.provider === 'probe-target'),
  JSON.stringify((autoBody.results ?? []).map(result => result.provider)))
check('an unnamed diagnostic skips routes that already have a reading',
  !(autoBody.results ?? []).some(result => result.provider === 'deepseek' || result.provider === 'deepseek-official'),
  JSON.stringify((autoBody.results ?? []).map(result => result.provider)))
console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) failed.`)
process.exit(failures === 0 ? 0 : 1)
