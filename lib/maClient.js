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
        reject(new MAVerifyError('QUEUE', '墨安过码并发已满，等待超时', { retryable: true }))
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

/**
 * 墨安过码 API 客户端。
 * 接口契约：GET /pass_uni?gt=..&challenge=..[&key=..][&account=uid]
 * 成功：{ code: 0, data: { result: "success", challenge, validate, type? } }
 */
export class MAVerifyClient {
  constructor (config, deps = {}) {
    this.config = config
    this.url = new URL(config.api.url)
    this.key = config.api.key || ''
    this.timeoutMs = config.api.timeoutMs
    this.accountParam = config.api.accountParam !== false
    this.fetch = deps.fetch || globalThis.fetch
    this.now = deps.now || (() => Date.now())
    this.semaphore = new Semaphore(config.api.maxConcurrent || 2)
    if (typeof this.fetch !== 'function') {
      throw new MAVerifyError('CONFIG', '当前运行环境没有 fetch（Node.js 需要 >= 18）')
    }
  }

  buildSolveUrl ({ gt, challenge, uid }) {
    const url = new URL(this.url)
    url.searchParams.set('gt', gt)
    url.searchParams.set('challenge', challenge)
    if (this.key) url.searchParams.set('key', this.key)
    if (this.accountParam && uid && /^\d{5,20}$/.test(String(uid))) {
      url.searchParams.set('account', String(uid))
    }
    return url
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
      throw new MAVerifyError('INVALID_RESPONSE', '墨安过码返回的不是 JSON 对象')
    }
    return body
  }

  validateSolved (body, input) {
    if (Number(body.code) !== 0) {
      throw new MAVerifyError('API', body.message || body.msg || '墨安过码返回失败', { cause: body })
    }
    const data = isObject(body.data) ? body.data : null
    if (!data) throw new MAVerifyError('INVALID_RESPONSE', '墨安过码返回缺少 data')
    if (data.result && data.result !== 'success') {
      throw new MAVerifyError('API', data.message || '墨安过码未返回 success', { cause: body })
    }
    const validate = data.validate || data.geetest_validate
    if (typeof validate !== 'string' || !validate.trim()) {
      throw new MAVerifyError('INVALID_RESPONSE', '墨安过码返回缺少 validate')
    }
    const challenge = data.challenge || data.geetest_challenge || input.challenge
    if (typeof challenge !== 'string' || !challenge.trim()) {
      throw new MAVerifyError('INVALID_RESPONSE', '墨安过码返回缺少 challenge')
    }
    return {
      validate: validate.trim(),
      challenge: challenge.trim(),
      type: data.type || '',
      raw: data
    }
  }

  async solve ({ gt, challenge, uid = '', type = '' } = {}) {
    if (!this.config.enabled) throw new MAVerifyError('CONFIG', '插件已关闭（enabled=false）')
    if (typeof gt !== 'string' || !gt.trim()) throw new MAVerifyError('API', '缺少 gt')
    if (typeof challenge !== 'string' || !challenge.trim()) throw new MAVerifyError('API', '缺少 challenge')

    const input = { gt: gt.trim(), challenge: challenge.trim(), uid: uid ? String(uid) : '', type }
    const url = this.buildSolveUrl(input)
    const started = this.now()
    await this.semaphore.acquire(this.timeoutMs)
    try {
      const body = await this.request(url, {
        method: 'GET',
        headers: {
          accept: 'application/json',
          'user-agent': 'MAVerify-Plugin/1.0 (+Yunzai)'
        },
        signal: AbortSignal.timeout(this.timeoutMs)
      })
      const solved = this.validateSolved(body, input)
      solved.ms = this.now() - started
      return solved
    } finally {
      this.semaphore.release()
    }
  }

  async health () {
    const url = new URL(this.url)
    url.pathname = url.pathname.replace(/\/(?:pass_uni|MA)\/?$/i, '/health')
    url.search = ''
    const body = await this.request(url, {
      method: 'GET',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(Math.min(8000, this.timeoutMs))
    })
    return body
  }
}
