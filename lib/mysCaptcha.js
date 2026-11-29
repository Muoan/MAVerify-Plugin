import { log } from './log.js'
import { errorMessage, toUserMessage } from './errors.js'

export const CAPTCHA_RETCODES = new Set([1034, 10035])

const RECORD_HOST = 'https://api-takumi-record.mihoyo.com/'
const CREATE_PATH = 'game_record/app/card/wapi/createVerification'
const VERIFY_PATH = 'game_record/app/card/wapi/verifyVerification'

const GAME_HEADER = {
  gs: '2',
  sr: '6',
  star: '6',
  zzz: '8'
}

const ACCOUNT_HEADER_ALLOW = new Set([
  'user-agent', 'referer', 'origin', 'x-rpc-app_version', 'x-rpc-client_type',
  'x-rpc-device_id', 'x-rpc-device_fp', 'x-rpc-device_name', 'x-rpc-device_model',
  'x-rpc-sys_version', 'x-rpc-challenge_game', 'x-rpc-app_id', 'x-rpc-channel',
  'x-rpc-signgame', 'x-rpc-platform', 'x-requested-with'
])

export function normalizeGame (game) {
  if (game === 'star') return 'sr'
  return ['gs', 'sr', 'zzz'].includes(game) ? game : 'gs'
}

export function challengeGameHeader (game) {
  return GAME_HEADER[normalizeGame(game)] || '2'
}

export function isCnMys (mysApi) {
  const server = String(mysApi?.server || '')
  if (!server) return true
  if (/^(os_|prod_official|prod_gf_us|prod_gf_eu|prod_gf_jp|prod_gf_sg)/i.test(server)) return false
  return /(^cn_|_cn$)/i.test(server)
}

function fallbackHeaders (mysApi) {
  return {
    'x-rpc-app_version': '2.40.1',
    'x-rpc-client_type': '5',
    'User-Agent': `Mozilla/5.0 (Linux; Android 12; ${mysApi?.device || 'Yz-MAVerify'}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/99.0.4844.73 Mobile Safari/537.36 miHoYoBBS/2.40.1`,
    Referer: 'https://webstatic.mihoyo.com/',
    Origin: 'https://webstatic.mihoyo.com',
    'X-Requested-With': 'com.mihoyo.hyperion'
  }
}

/** 尽量复用宿主 MysApi 的 DS / 版本头，避免自己维护米游社签名。 */
export function buildMysHeaders (mysApi, { query = '', body = '', game = 'gs' } = {}) {
  let headers = {}
  const getHeaders = mysApi?.getHeaders
  if (typeof getHeaders === 'function') {
    try {
      headers = getHeaders.length >= 4
        ? getHeaders.call(mysApi, undefined, query, body, false)
        : getHeaders.call(mysApi, query, body)
    } catch (error) {
      log.debug(`复用 MysApi.getHeaders 失败：${errorMessage(error)}`)
    }
  }
  headers = headers && typeof headers === 'object' ? { ...headers } : {}

  if (!headers.DS && typeof mysApi?.getDs === 'function') {
    try {
      const ds = mysApi.getDs(query, body)
      if (ds) headers.DS = ds
    } catch (error) {
      log.debug(`MysApi.getDs 失败：${errorMessage(error)}`)
    }
  }

  headers = { ...fallbackHeaders(mysApi), ...headers }
  if (mysApi?.cookie) headers.Cookie = mysApi.cookie
  if (mysApi?.device) headers['x-rpc-device_id'] = mysApi.device
  const deviceFp = mysApi?._device_fp?.data?.device_fp || mysApi?.deviceFp
  if (deviceFp) headers['x-rpc-device_fp'] = deviceFp
  headers['x-rpc-challenge_game'] = challengeGameHeader(game)
  if (body) headers['Content-Type'] = 'application/json'
  return headers
}

async function requestJson (fetchImpl, url, options = {}) {
  let response
  try {
    response = await fetchImpl(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
      ...options
    })
  } catch (error) {
    throw new Error(`米游社验证码接口请求失败：${errorMessage(error)}`)
  }
  const text = await response.text()
  let body
  try {
    body = JSON.parse(text)
  } catch {
    throw new Error(`米游社验证码接口返回非 JSON（HTTP ${response.status}）`)
  }
  if (!response.ok) {
    throw new Error(body?.message || `米游社验证码接口 HTTP ${response.status}`)
  }
  return body
}

/**
 * refresh 模式需要账号上下文，MA 会用它自己创建新挑战。
 * 这里只交给 MA 允许的白名单头；Cookie 单独放在 account.cookie。
 */
export function buildAccountContext (mysApi, { game = 'gs', uid = '', kind = 'verification' } = {}) {
  const cookie = typeof mysApi?.cookie === 'string' ? mysApi.cookie : ''
  const accountUid = String(uid || mysApi?.uid || '')
  if (!/^\d{5,20}$/.test(accountUid) || cookie.length < 30) return null

  const rawHeaders = buildMysHeaders(mysApi, { query: 'is_high=true', game })
  const headers = {}
  for (const [name, value] of Object.entries(rawHeaders)) {
    const lower = name.toLowerCase()
    if (ACCOUNT_HEADER_ALLOW.has(lower) && typeof value === 'string' && value.length <= 8192) {
      headers[lower] = value
    }
  }

  return {
    uid: accountUid,
    game,
    region: 'cn',
    kind,
    cookie,
    deviceId: mysApi?.device || '',
    deviceFp: mysApi?._device_fp?.data?.device_fp || mysApi?.deviceFp || '',
    headers
  }
}

export async function createMysChallenge (mysApi, { game = 'gs', isHigh = true, fetchImpl = globalThis.fetch } = {}) {
  if (!isCnMys(mysApi)) throw new Error('国际服账号暂不支持墨安过码，请使用国服账号')
  const query = `is_high=${isHigh ? 'true' : 'false'}`
  const url = `${RECORD_HOST}${CREATE_PATH}?${query}`
  const headers = buildMysHeaders(mysApi, { query, game })
  const body = await requestJson(fetchImpl, url, { method: 'GET', headers })
  if (Number(body?.retcode) !== 0) {
    throw new Error(`createVerification 失败：${body?.message || body?.retcode}`)
  }
  const data = body?.data
  if (!data?.gt || !data?.challenge) {
    throw new Error('createVerification 未返回 gt/challenge')
  }
  return { gt: String(data.gt), challenge: String(data.challenge), raw: data }
}

export async function verifyMysChallenge (mysApi, { challenge, validate, game = 'gs', fetchImpl = globalThis.fetch } = {}) {
  const payload = {
    geetest_challenge: challenge,
    geetest_validate: validate,
    geetest_seccode: `${validate}|jordan`
  }
  const rawBody = JSON.stringify(payload)
  const headers = buildMysHeaders(mysApi, { query: '', body: rawBody, game })
  const body = await requestJson(fetchImpl, `${RECORD_HOST}${VERIFY_PATH}`, {
    method: 'POST',
    headers,
    body: rawBody
  })
  if (Number(body?.retcode) !== 0) {
    throw new Error(`verifyVerification 失败：${body?.message || body?.retcode}`)
  }
  const verified = body?.data?.challenge
  if (!verified) throw new Error('verifyVerification 未返回 challenge')
  return String(verified)
}

function retryData (data, verifiedChallenge, game) {
  const source = data && typeof data === 'object' ? data : {}
  return {
    ...source,
    headers: {
      ...(source.headers || {}),
      'x-rpc-challenge': verifiedChallenge,
      'x-rpc-challenge_game': challengeGameHeader(game)
    }
  }
}

/**
 * Yunzai-genshin / miao-plugin 的 mys.req.err Handler 入口。
 * 只有国服、且 retcode 为 1034/10035 时才接管；其余情况返回 false 交还宿主。
 */
export async function handleMysCaptcha ({ e, args, runtime }) {
  const { mysApi, type, res, data, mysInfo } = args || {}
  if (!runtime?.config?.enabled || !runtime?.config?.adapters?.genshinMiao?.enabled) return false
  if (!res || !CAPTCHA_RETCODES.has(Number(res.retcode))) return false
  if (res._maVerifyRetried) return false
  if (!mysApi || typeof mysApi.getData !== 'function') return false
  const rawGame = mysApi.game || e?.game || mysInfo?.e?.game || 'gs'
  if (!['gs', 'sr', 'star', 'zzz'].includes(rawGame)) return false
  res._maVerifyRetried = true

  const game = normalizeGame(rawGame)
  const uid = String(mysApi.uid || mysInfo?.uid || e?.uid || '')
  const started = Date.now()
  let phase = 'create'

  try {
    log.mark(`[验证码] 接管 UID:${uid || '未知'} type:${type} retcode:${res.retcode} game:${game}`)
    const challenge = await createMysChallenge(mysApi, {
      game,
      isHigh: runtime.config.behavior.isHigh !== false
    })
    phase = 'solve'
    const configuredMode = runtime.config.api?.challengeMode || 'single'
    const account = configuredMode === 'refresh' && !runtime.client.legacy
      ? buildAccountContext(mysApi, { game, uid })
      : null
    const mode = configuredMode === 'refresh' && !runtime.client.legacy && account ? 'refresh' : 'single'
    if (configuredMode === 'refresh' && runtime.client.legacy) {
      log.info('[验证码] 当前是旧版 GET 接口，本次降级为 single（不发送 Cookie）')
    } else if (configuredMode === 'refresh' && !account) {
      log.info('[验证码] 缺少可用的账号上下文，本次降级为 single（不发送 Cookie）')
    }
    const solved = await runtime.client.solve({
      gt: challenge.gt,
      challenge: challenge.challenge,
      uid,
      type: `mys:${type || 'unknown'}`,
      mode,
      account
    })
    phase = 'verify'
    const verifiedChallenge = await verifyMysChallenge(mysApi, {
      challenge: solved.challenge || challenge.challenge,
      validate: solved.validate,
      game
    })
    phase = 'retry'
    const retried = await mysApi.getData(type, retryData(data, verifiedChallenge, game))
    const ok = retried && !CAPTCHA_RETCODES.has(Number(retried.retcode))
    runtime.stats.record({
      ok,
      type: `mys:${type || 'unknown'}`,
      uid,
      ms: Date.now() - started,
      retcode: retried?.retcode ?? '',
      error: ok ? '' : '重试后仍返回验证码',
      source: 'mys-handler'
    })
    if (ok) {
      log.mark(`[验证码] 通过并重试成功 UID:${uid || '未知'} type:${type} retcode:${retried.retcode} mode:${solved.mode || mode} attempts:${solved.attempts || 1}`)
      return retried
    }
    log.warn(`[验证码] 重试后仍失败 UID:${uid || '未知'} type:${type}`)
    return false
  } catch (error) {
    runtime.stats.record({
      ok: false,
      type: `mys:${type || 'unknown'}`,
      uid,
      ms: Date.now() - started,
      error: `${phase}: ${errorMessage(error)}`,
      source: 'mys-handler'
    })
    log.warn(`[验证码] ${phase} 阶段失败 UID:${uid || '未知'}：${errorMessage(error)}`)
    if (runtime.config.behavior.replyOnFailure && typeof e?.reply === 'function') {
      await Promise.resolve(e.reply(`米游社验证码自动处理失败：${toUserMessage(error)}`)).catch(() => {})
    }
    return false
  }
}
