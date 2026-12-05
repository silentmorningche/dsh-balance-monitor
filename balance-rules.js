/* SPDX-License-Identifier: MIT */
/**
 * Balance query rules.
 *
 * A rule turns one provider route into a balance reading. Two kinds exist:
 *
 * - Built-in rules cover providers whose balance API is public and whose
 *   response shape is stable (Moonshot/Kimi, MiniMax, Alibaba token plan).
 * - User rules cover everything else: a custom endpoint, a custom gateway, or
 *   a provider whose balance API this plugin has never heard of. They are
 *   declared in the plugin's own configuration and name the response field
 *   that holds the number.
 *
 * Every rule resolves its own URL against the route's base URL and never
 * carries a credential: the caller supplies the resolved key, so rotating a
 * key takes effect on the next read without touching a rule.
 */

/** @typedef {object} BalanceRule
 * @property {string} id Stable rule id, also the configuration key.
 * @property {string} [provider] Route id this rule binds to. Absent means "applies to any route".
 * @property {string} [label] Human-readable label shown in the UI.
 * @property {string} [url] Absolute or base-relative URL of the balance endpoint.
 * @property {'bearer'|'x-api-key'} [auth] How the API key is presented.
 * @property {'GET'|'POST'} [method] HTTP method.
 * @property {string[]} [path] JSON path to the numeric value in the response.
 * @property {string} [unit] Currency or unit label.
 * @property {string} [note] Short explanation shown when the rule is used.
 */

/**
 * Built-in rules, keyed by rule id.
 *
 * A built-in rule names an absolute endpoint. The provider routes carry
 * endpoints shaped for model requests — `https://api.minimaxi.com/anthropic`,
 * `https://api.kimi.com/coding/v1` — so a path appended to them would not
 * reach the balance API. A user rule may give an absolute endpoint or a path
 * relative to the route's endpoint.
 */
/**
 * Console home for each provider, opened by clicking its row.
 *
 * The bare origin is used on purpose: deep links into a console's billing page
 * change between releases, while the site root always resolves and the account
 * balance is one click away. A user rule may override the entry with its own
 * `platformUrl`.
 */
export const PLATFORM_URLS = {
  'deepseek-official': 'https://platform.deepseek.com/',
  'deepseek': 'https://platform.deepseek.com/',
  'deepseek-account': 'https://platform.deepseek.com/',
  // The China console moved to the .cn host: platform.minimaxi.com answers 307
  // to platform.minimax.cn.
  'minimax-cn': 'https://platform.minimax.cn/',
  'minimax': 'https://platform.minimax.io/',
  // Moonshot renamed its platform to Kimi; both regional consoles follow.
  'moonshotai-cn': 'https://platform.kimi.com/',
  'moonshotai': 'https://platform.kimi.ai/',
  // Zhipu has no platform.* console: platform.bigmodel.cn redirects to the bare
  // host, which is the console itself.
  'zai-coding-cn': 'https://bigmodel.cn/',
  // z.ai serves the chat product at its root; the API platform is this page.
  'zai': 'https://z.ai/manage-apikey/apikey-list',
  'qwen-token-plan': 'https://bailian.console.aliyun.com/',
  'qwen-token-plan-cn': 'https://bailian.console.aliyun.com/',
  'qwen-token-plan-individual': 'https://bailian.console.aliyun.com/',
}

export const BUILTIN_RULES = {
  'zai-coding-cn-quota': {
    id: 'zai-coding-cn-quota',
    provider: 'zai-coding-cn',
    label: '智谱 Coding Plan 额度',
    // The monitor endpoint answers a JSON envelope (HTTP 200 with a business
    // code) and authenticates with the bare key, not a bearer token.
    url: 'https://open.bigmodel.cn/api/monitor/usage/quota/limit',
    auth: 'raw',
    method: 'GET',
    unit: '%',
    note: '智谱 Coding Plan 的额度查询接口，使用裸 Key 认证，返回额度百分比。',
  },
  'zai-quota': {
    id: 'zai-quota',
    provider: 'zai',
    label: 'Z.ai Coding Plan 额度',
    url: 'https://api.z.ai/api/monitor/usage/quota/limit',
    auth: 'raw',
    method: 'GET',
    unit: '%',
    note: 'Z.ai Coding Plan 的额度查询接口。',
  },
  'deepseek-balance': {
    id: 'deepseek-balance',
    provider: 'deepseek-official',
    label: 'DeepSeek 余额',
    url: 'https://api.deepseek.com/user/balance',
    auth: 'bearer',
    method: 'GET',
    path: ['balance_infos', '0', 'total_balance'],
    // The response names the wallet currency; reading it keeps a USD account
    // labelled USD instead of the rule's default.
    unitPath: ['balance_infos', '0', 'currency'],
    unit: 'CNY',
    note: 'DeepSeek 开放平台账户余额，使用 DEEPSEEK_API_KEY 查询。',
    apiKeyEnv: 'DEEPSEEK_API_KEY',
  },
  'deepseek-balance-alt': {
    id: 'deepseek-balance-alt',
    provider: 'deepseek',
    label: 'DeepSeek 余额',
    url: 'https://api.deepseek.com/user/balance',
    auth: 'bearer',
    method: 'GET',
    path: ['balance_infos', '0', 'total_balance'],
    unitPath: ['balance_infos', '0', 'currency'],
    unit: 'CNY',
    note: 'DeepSeek 开放平台账户余额。',
    apiKeyEnv: 'DEEPSEEK_API_KEY',
  },
  'moonshot-balance': {
    id: 'moonshot-balance',
    provider: 'moonshotai-cn',
    label: 'Moonshot / Kimi 余额',
    url: 'https://api.moonshot.cn/v1/users/me/balance',
    auth: 'bearer',
    method: 'GET',
    path: ['data', 'available_balance'],
    unit: 'CNY',
    note: 'Moonshot 开放平台账户余额。',
  },
  'moonshot-balance-intl': {
    id: 'moonshot-balance-intl',
    provider: 'moonshotai',
    label: 'Moonshot / Kimi 余额（国际）',
    url: 'https://api.moonshot.ai/v1/users/me/balance',
    auth: 'bearer',
    method: 'GET',
    path: ['data', 'available_balance'],
    unit: 'USD',
    note: 'Moonshot 国际站账户余额。',
  },
  'minimax-balance': {
    id: 'minimax-balance',
    provider: 'minimax-cn',
    label: 'MiniMax 余额',
    url: 'https://api.minimaxi.com/v1/account/balance',
    auth: 'bearer',
    method: 'GET',
    path: ['account', 'balance'],
    unit: 'CNY',
    note: 'MiniMax 开放平台账户余额。该接口要求管理（集团）密钥；存储为 MINIMAX_ADMIN_API_KEY 即可生效，未存储时回退到该路由自身的密钥。',
    apiKeyEnv: 'MINIMAX_ADMIN_API_KEY',
  },
  'minimax-balance-intl': {
    id: 'minimax-balance-intl',
    provider: 'minimax',
    label: 'MiniMax 余额（国际）',
    url: 'https://api.minimax.io/v1/account/balance',
    auth: 'bearer',
    method: 'GET',
    path: ['account', 'balance'],
    unit: 'USD',
    note: 'MiniMax 国际站账户余额。',
  },
  'qwen-token-plan-balance': {
    id: 'qwen-token-plan-balance',
    provider: 'qwen-token-plan',
    label: '通义千问 Token 套餐余量',
    url: 'https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1/users/me/balance',
    auth: 'bearer',
    method: 'GET',
    path: ['data', 'available_balance'],
    unit: 'CNY',
    note: '阿里云百炼 Token 套餐剩余额度。',
  },
  'qwen-token-plan-balance-cn': {
    id: 'qwen-token-plan-balance-cn',
    provider: 'qwen-token-plan-cn',
    label: '通义千问 Token 套餐余量（华北）',
    url: 'https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/users/me/balance',
    auth: 'bearer',
    method: 'GET',
    path: ['data', 'available_balance'],
    unit: 'CNY',
    note: '阿里云百炼 Token 套餐剩余额度。',
  },
}

/**
 * Read a nested value by a path of object keys and array indexes.
 *
 * @param {unknown} root - Value to read from.
 * @param {readonly string[]} path - Keys to walk.
 * @returns {unknown} The value at `path`, or `undefined` when absent.
 */
export function readPath(root, path) {
  let current = root
  for (const key of path) {
    if (current === null || current === undefined) return undefined
    if (Array.isArray(current)) {
      current = current[Number(key)]
      continue
    }
    if (typeof current !== 'object') return undefined
    current = current[key]
  }
  return current
}

/**
 * Coerce a JSON value into a number, accepting the numeric strings that
 * provider APIs commonly return.
 *
 * @param {unknown} value - Value read from the response.
 * @returns {number | undefined} The number, or `undefined` when not numeric.
 */
export function toNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (trimmed === '') return undefined
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) ? parsed : undefined
}

/**
 * Search a response for the first number under a preferred field name.
 *
 * Providers wrap the figure differently — a wallet nests it under
 * `data.balance`, a quota plan under `data.limits[].percentage` — so a rule
 * without a path still finds something rather than reporting that no balance
 * field exists.
 *
 * @param {unknown} root - Parsed response.
 * @param {readonly string[]} [path] - Declared JSON path.
 * @returns {{ value: number, path: string } | undefined} The reading and where it was found.
 */
export function findNumber(root, path) {
  if (path !== undefined && path.length > 0) {
    const declared = toNumber(readPath(root, path))
    if (declared !== undefined) return { value: declared, path: path.join('.') }
  }
  const preferred = [
    'availableBalance', 'available_balance', 'balance', 'remaining', 'remain',
    'total_balance', 'total', 'amount', 'percentage', 'credit', 'quota', 'used',
  ]
  const visit = (node, depth) => {
    if (depth > 4 || node === null || typeof node !== 'object') return undefined
    if (Array.isArray(node)) {
      for (const item of node) {
        const hit = visit(item, depth + 1)
        if (hit !== undefined) return hit
      }
      return undefined
    }
    for (const key of preferred) {
      if (!(key in node)) continue
      const value = toNumber(node[key])
      if (value !== undefined) return { value, path: `deep.${key}` }
    }
    for (const value of Object.values(node)) {
      const hit = visit(value, depth + 1)
      if (hit !== undefined) return hit
    }
    return undefined
  }
  const found = visit(root, 0)
  if (found !== undefined) return found
  // Nothing named like a balance: take the first number that is not envelope
  // metadata, so a provider with an unfamiliar field name still reports a
  // figure the user can interpret instead of reporting no reading at all.
  const metadata = new Set([
    'code', 'status', 'success', 'request_id', 'requestId', 'id', 'http_status',
    'httpStatus', 'version', 'expiresAt', 'expires_at',
  ])
  const scan = (node, depth) => {
    if (depth > 4 || node === null || typeof node !== 'object') return undefined
    if (Array.isArray(node)) {
      for (const item of node) {
        const hit = scan(item, depth + 1)
        if (hit !== undefined) return hit
      }
      return undefined
    }
    for (const [key, raw] of Object.entries(node)) {
      if (metadata.has(key)) continue
      const value = toNumber(raw)
      if (value !== undefined) return { value, path: `field.${key}` }
    }
    for (const [key, raw] of Object.entries(node)) {
      if (metadata.has(key)) continue
      const hit = scan(raw, depth + 1)
      if (hit !== undefined) return hit
    }
    return undefined
  }
  return scan(root, 0)
}

/**
 * Extract a balance: the declared path first, then the conventional shapes,
 * then a bounded search for a preferred field name.
 *
 * @param {unknown} payload - Parsed JSON response.
 * @param {readonly string[]} [path] - Declared JSON path.
 * @returns {{ value: number, path: string } | undefined} The reading and the path it came from.
 */
export function extractBalance(payload, path) {
  if (path !== undefined && path.length > 0) {
    const value = toNumber(readPath(payload, path))
    if (value !== undefined) return { value, path: path.join('.') }
  }
  const conventional = [
    ['balance'], ['amount'], ['total'], ['remain'], ['remaining'], ['quota'],
    ['credit'], ['available_balance'], ['availableBalance'], ['account', 'balance'],
    ['data', 'balance'], ['data', 'available_balance'], ['data', 'amount'],
    ['data', 'total'], ['data', 'remaining'], ['result', 'balance'], ['result', 'amount'],
  ]
  for (const candidate of conventional) {
    const value = toNumber(readPath(payload, candidate))
    if (value !== undefined) return { value, path: candidate.join('.') }
  }
  return findNumber(payload, undefined)
}

/**
 * Resolve a rule's URL against the route's base URL.
 *
 * An absolute URL is used as it is. A relative path is appended to the route's
 * base URL, which is what a user rule means when it names a path beside the
 * endpoint they configured.
 *
 * @param {string} url - Rule URL, absolute or base-relative.
 * @param {string} baseURL - The provider route's base URL.
 * @returns {string} An absolute URL.
 */
export function resolveUrl(url, baseURL) {
  if (/^https?:\/\//i.test(url)) return url
  const base = String(baseURL ?? '').replace(/\/+$/, '')
  if (base === '') return url
  return `${base}${url.startsWith('/') ? '' : '/'}${url}`
}

/**
 * Pick the rule that applies to a provider route.
 *
 * A user rule for the exact route id wins over a built-in rule for it. A
 * built-in rule bound to the route wins over a rule that matches nothing in
 * particular.
 *
 * @param {string} provider - Route id.
 * @param {Record<string, BalanceRule>} userRules - User-declared rules by id.
 * @returns {BalanceRule | undefined} The applicable rule.
 */
export function selectRule(provider, userRules) {
  const declared = Object.values(userRules ?? {})
    .filter(rule => rule !== undefined && rule !== null)
  const exact = declared.find(rule => rule.provider === provider)
  if (exact !== undefined) return exact
  const builtin = Object.values(BUILTIN_RULES).find(rule => rule.provider === provider)
  if (builtin !== undefined) return builtin
  return declared.find(rule => rule.provider === undefined && rule.url !== undefined)
}
