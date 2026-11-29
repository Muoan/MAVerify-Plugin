import { MAVerifyError, errorMessage } from './errors.js'

class Semaphore {
  constructor (max) {
    this.max = max
    this.active = 0
    this.queue = []
  }

  async acquire (timeoutMs = 30000) {
    if (this.active < this.max) {
      this.active += 1
      return
    }
    // release() 会把名额直接转交给队首，因此这里返回时不再自增。
    await new Promise((resolve, reject) => {
      const waiter = { resolve, reject, timer: null }
      waiter.timer = setTimeout(() => {
        const index = this.queue.indexOf(waiter)
        if (index !== -1) this.queue.splice(index, 1)
        reject(new MAVerifyError('QUEUE', '游戏验证并发已满，等待超时', { retryable: true }))
      }, timeoutMs)
      this.queue.push(waiter)
    })
  }

  release () {
    const next = this.queue.shift()
    if (next) {
      clearTimeout(next.timer)
      next.resolve()
      return
    }
    this.active = Math.max(0, this.active - 1)
  }
}

function isObject (value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function parseJson (text) {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function isLegacyEndpoint (url) {
  return /\/(?:pass_uni|MA)\/?$/i.test(url.pathname)
}

function v2Endpoint (url) {
  if (/\/MA\/v2\/?$/i.test(url.pathname)) return new URL(url.toString())
  return new URL('/MA/v2', url.origin)
}

function healthEndpoint (url) {
  return new URL('/health', url.origin)
}

/**
 * 游戏验证 API 客户端。
 *
 * 新版（推荐）：POST /MA/v2
 *   body: { gt, challenge, mode: "single" | "refresh", account?, captcha_id?, risk_type? }
 *   key 通过 X-API-Key 请求头发送
 *
 * 旧版兼容：GET /MA 或 /pass_uni?gt=..&challenge=..[&key=..][&account=uid]
 *   旧版只支持单次挑战，不支持 refresh。
 */
export class MAVerifyClient {
  constructor (config, deps = {}) {
    this.config = config
    this.url = new URL(config.api.url)
    this.key = config.api.key || ''
    this.timeoutMs = config.api.timeoutMs
    this.accountParam = config.api.accountParam !== false
    this.mode = config.api.challengeMode || 'single'
    this.legacy = isLegacyEndpoint(this.url)
    this.endpoint = this.legacy ? new URL(this.url.toString()) : v2Endpoint(this.url)
    this.fetch = deps.fetch || globalThis.fetch
    this.now = deps.now || (() => Date.now())
    this.semaphore = new Semaphore(config.api.maxConcurrent || 2)
    if (typeof this.fetch !== 'function') {
      throw new MAVerifyError('CONFIG', '当前运行环境没有 fetch（Node.js 需要 >= 18）')
    }
  }

  buildSolveUrl ({ gt, challenge, uid }) {
    const url = new URL(this.endpoint)
    url.searchParams.set('gt', gt)
    url.searchParams.set('challenge', challenge)
    if (this.key) url.searchParams.set('key', this.key)
    if (this.accountParam && uid && /^\d{5,20}$/.test(String(uid))) {
      url.searchParams.set('account', String(uid))
    }
    return url
  }

  buildAccount (account, uid, mode) {
    if (mode === 'refresh') {
      if (!isObject(account) || typeof account.cookie !== 'string' || account.cookie.length < 30) {
        throw new MAVerifyError('CONFIG', 'refresh 模式需要 account.cookie；请改用 single 或由插件提供账号上下文')
      }
      const out = { ...account }
      if (uid) out.uid = String(uid)
      return out
    }
    // single 模式不发送 Cookie，只保留 uid 便于程序台账。
    const id = uid || account?.uid
    return id && /^\d{5,20}$/.test(String(id)) ? { uid: String(id) } : undefined
  }

  buildRequestBody ({ gt, challenge, uid, account, mode, captchaId, riskType }) {
    const body = { mode }
    if (gt) body.gt = gt
    if (challenge) body.challenge = challenge
    if (captchaId) body.captcha_id = captchaId
    if (riskType) body.risk_type = riskType
    const accountBody = this.buildAccount(account, uid, mode)
    if (accountBody) body.account = accountBody
    return body
  }

  async request (url, options = {}) {
    let response
    try {
      response = await this.fetch(url, options)
    } catch (error) {
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
        throw new MAVerifyError('TIMEOUT', `请求超时（${this.timeoutMs}ms）`, { cause: error, retryable: true })
      }
      throw new MAVerifyError('NETWORK', errorMessage(error), { cause: error, retryable: true })
    }

    const text = await response.text()
    const body = parseJson(text)
    if (!response.ok) {
      const message = body?.message || body?.msg || `HTTP ${response.status}`
      throw new MAVerifyError('API', message, { cause: body, retryable: response.status >= 500 || response.status === 429 })
    }
    if (!isObject(body)) {
      throw new MAVerifyError('INVALID_RESPONSE', '游戏验证程序返回的不是 JSON 对象')
    }
    return body
  }

  validateSolved (body, input) {
    if (Number(body.code) !== 0) {
      throw new MAVerifyError('API', body.message || body.msg || '游戏验证程序返回失败', { cause: body })
    }
    const data = isObject(body.data) ? body.data : null
    if (!data) throw new MAVerifyError('INVALID_RESPONSE', '游戏验证程序返回缺少 data')
    if (data.result && data.result !== 'success') {
      throw new MAVerifyError('API', data.message || '游戏验证程序未返回 success', { cause: body })
    }

    // V4 预验证返回 pass_token 等证明字段；V3 返回 validate。
    if (data.type === 'v4' || data.pass_token) {
      const validate = data.pass_token || data.validate
      if (typeof validate !== 'string' || !validate.trim()) {
        throw new MAVerifyError('INVALID_RESPONSE', 'V4 返回缺少 pass_token')
      }
      return {
        validate: validate.trim(),
        challenge: input.challenge || data.captcha_id || '',
        type: 'v4',
        mode: data.mode || input.mode || 'single',
        attempts: Number(data.attempts) || 1,
        refreshed: Boolean(data.refreshed),
        v4: data,
        raw: data
      }
    }

    const validate = data.validate || data.geetest_validate
    if (typeof validate !== 'string' || !validate.trim()) {
      throw new MAVerifyError('INVALID_RESPONSE', '游戏验证程序返回缺少 validate')
    }
    const challenge = data.challenge || data.geetest_challenge || input.challenge
    if (typeof challenge !== 'string' || !challenge.trim()) {
      throw new MAVerifyError('INVALID_RESPONSE', '游戏验证程序返回缺少 challenge')
    }
    return {
      validate: validate.trim(),
      challenge: challenge.trim(),
      type: data.type || '',
      mode: data.mode || input.mode || 'single',
      attempts: Number(data.attempts) || 1,
      refreshed: Boolean(data.refreshed),
      raw: data
    }
  }

  async solve ({ gt, challenge, uid = '', type = '', mode = '', account = null, captchaId = '', riskType = '' } = {}) {
    if (!this.config.enabled) throw new MAVerifyError('CONFIG', '插件已关闭（enabled=false）')
    const useMode = mode || this.mode
    if (!['single', 'refresh'].includes(useMode)) {
      throw new MAVerifyError('CONFIG', 'mode 只支持 single 或 refresh')
    }
    if (this.legacy && useMode === 'refresh') {
      throw new MAVerifyError('CONFIG', '旧版 GET 接口不支持 refresh，请把 api.url 改为 https://verify.yzai.top/')
    }
    if (!captchaId && (typeof gt !== 'string' || !gt.trim())) throw new MAVerifyError('API', '缺少 gt')
    if (!captchaId && (typeof challenge !== 'string' || !challenge.trim())) throw new MAVerifyError('API', '缺少 challenge')

    const input = {
      gt: gt ? gt.trim() : '',
      challenge: challenge ? challenge.trim() : '',
      uid: uid ? String(uid) : '',
      type,
      mode: useMode,
      captchaId,
      riskType
    }
    const started = this.now()
    await this.semaphore.acquire(this.timeoutMs)
    try {
      let body
      if (this.legacy) {
        const url = this.buildSolveUrl(input)
        body = await this.request(url, {
          method: 'GET',
          headers: {
            accept: 'application/json',
            'user-agent': 'MAVerify-Plugin/1.2 (+Yunzai)'
          },
          signal: AbortSignal.timeout(this.timeoutMs)
        })
      } else {
        const payload = this.buildRequestBody({ ...input, account })
        body = await this.request(this.endpoint, {
          method: 'POST',
          headers: {
            accept: 'application/json',
            'content-type': 'application/json',
            'user-agent': 'MAVerify-Plugin/1.2 (+Yunzai)',
            ...(this.key ? { 'x-api-key': this.key } : {})
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(this.timeoutMs)
        })
      }
      const solved = this.validateSolved(body, input)
      solved.ms = this.now() - started
      return solved
    } finally {
      this.semaphore.release()
    }
  }

  async health () {
    const body = await this.request(healthEndpoint(this.url), {
      method: 'GET',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(Math.min(8000, this.timeoutMs))
    })
    return body
  }
}
