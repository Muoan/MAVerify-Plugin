import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { log } from '../log.js'
import { errorMessage } from '../errors.js'

const PATCHED = Symbol.for('maverify.xiaoyao.patched')

function uidOf (instance) {
  return instance?.e?.uid
}

function typeOf (instance, suffix) {
  return `xiaoyao:${instance?.e?.isGroup ? 'group-' : ''}${suffix}`
}

function record (stats, { ok, type, instance, started, error }) {
  stats?.record({
    ok,
    type,
    uid: uidOf(instance),
    ms: Date.now() - started,
    error: error ? errorMessage(error) : '',
    source: 'xiaoyao'
  })
}

/**
 * 一次性接管 xiaoyao 的三个验证码入口：
 * - crack_geetest：账号密码登录（返回 geetest 三件套）
 * - bbsGeetest：社区签到 / 帖子验证码（返回 verifyVerification 后的 challenge）
 * - geetest：游戏每日签到（返回 validate）
 *
 * 任一入口没有 gt/challenge 或游戏验证失败时，按 fallbackManual 回退原逻辑。
 */
export function patchXiaoyaoClass (Class, client, options = {}) {
  const prototype = Class?.prototype
  if (!prototype) return { patched: false, reason: 'no-prototype' }

  const features = {
    login: options.features?.login !== false,
    bbs: options.features?.bbs !== false,
    sign: options.features?.sign !== false
  }
  const featureOf = { crack_geetest: 'login', bbsGeetest: 'bbs', geetest: 'sign' }
  const names = ['crack_geetest', 'bbsGeetest', 'geetest']
  const existing = names.filter(name => typeof prototype[name] === 'function')
  if (!existing.length) return { patched: false, reason: 'no-crack-geetest' }
  const candidates = existing.filter(name => features[featureOf[name]] && !prototype[name][PATCHED])
  if (!candidates.length) {
    return { patched: false, reason: existing.some(name => prototype[name][PATCHED]) ? 'already-patched' : 'features-disabled' }
  }

  const fallbackManual = options.fallbackManual !== false
  const stats = options.stats
  const originals = {}
  const patchedNames = []

  const fallback = (name, self, args) => {
    if (fallbackManual && typeof originals[name] === 'function') {
      return originals[name].apply(self, args)
    }
    return ''
  }

  async function solve (self, data, type) {
    const started = Date.now()
    try {
      const solved = await client.solve({
        gt: data.gt,
        challenge: data.challenge,
        uid: uidOf(self),
        type,
        // xiaoyao 的登录 / 社区挑战类型与 MA 的 refresh 重建接口不一一对应，固定单次挑战。
        mode: 'single'
      })
      return { solved, started }
    } catch (error) {
      log.warn(`[xiaoyao] ${type} 游戏验证失败：${errorMessage(error)}${fallbackManual ? '，回退原流程' : ''}`)
      return { error, started }
    }
  }

  if (candidates.includes('crack_geetest')) {
    originals.crack_geetest = prototype.crack_geetest
    prototype.crack_geetest = async function crackGeetestWithMaVerify (...args) {
      const data = this?.aigis_captcha_data
      if (!data?.gt || !data?.challenge) return fallback('crack_geetest', this, args)
      const type = typeOf(this, 'login')
      const { solved, error, started } = await solve(this, data, type)
      if (!solved) {
        record(stats, { ok: false, type, instance: this, started, error })
        return fallback('crack_geetest', this, args)
      }
      record(stats, { ok: true, type, instance: this, started })
      return {
        data: {
          geetest_challenge: solved.challenge || data.challenge,
          geetest_validate: solved.validate,
          geetest_seccode: `${solved.validate}|jordan`
        }
      }
    }
    prototype.crack_geetest[PATCHED] = true
    patchedNames.push('crack_geetest')
  }

  if (candidates.includes('bbsGeetest')) {
    originals.bbsGeetest = prototype.bbsGeetest
    prototype.bbsGeetest = async function bbsGeetestWithMaVerify (...args) {
      const type = typeOf(this, 'bbs')
      let captcha
      try {
        // 必须走 xiaoyao 自己的 bbsGetCaptcha，复用它的 Cookie / 设备头 / BBS session。
        captcha = await this.getData('bbsGetCaptcha', false)
      } catch (error) {
        log.warn(`[xiaoyao] bbsGetCaptcha 失败：${errorMessage(error)}`)
        return fallback('bbsGeetest', this, args)
      }
      const data = captcha?.data
      if (Number(captcha?.retcode) !== 0 || !data?.gt || !data?.challenge) {
        return fallback('bbsGeetest', this, args)
      }

      const { solved, error, started } = await solve(this, data, type)
      if (!solved) {
        record(stats, { ok: false, type, instance: this, started, error })
        return fallback('bbsGeetest', this, args)
      }

      try {
        const verified = await this.getData('bbsCaptchaVerify', {
          ...data,
          validate: solved.validate
        }, false)
        const challenge = verified?.data?.challenge
        if (Number(verified?.retcode) !== 0 || !challenge) {
          throw new Error(`bbsCaptchaVerify 未返回 challenge（${verified?.retcode}）`)
        }
        record(stats, { ok: true, type, instance: this, started })
        return challenge
      } catch (error) {
        record(stats, { ok: false, type, instance: this, started, error })
        log.warn(`[xiaoyao] 社区验证码校验失败：${errorMessage(error)}${fallbackManual ? '，回退原流程' : ''}`)
        return fallback('bbsGeetest', this, args)
      }
    }
    prototype.bbsGeetest[PATCHED] = true
    patchedNames.push('bbsGeetest')
  }

  if (candidates.includes('geetest')) {
    originals.geetest = prototype.geetest
    prototype.geetest = async function geetestWithMaVerify (data, ...args) {
      if (!data?.gt || !data?.challenge) return fallback('geetest', this, [data, ...args])
      const type = typeOf(this, 'sign')
      const { solved, error, started } = await solve(this, data, type)
      if (!solved) {
        record(stats, { ok: false, type, instance: this, started, error })
        return fallback('geetest', this, [data, ...args])
      }
      record(stats, { ok: true, type, instance: this, started })
      return solved.validate
    }
    prototype.geetest[PATCHED] = true
    patchedNames.push('geetest')
  }

  return {
    patched: patchedNames.length > 0,
    reason: patchedNames.length > 0 ? 'patched' : 'no-crack-geetest',
    methods: patchedNames,
    unpatch () {
      for (const name of patchedNames) {
        if (prototype[name]?.[PATCHED] && originals[name]) {
          prototype[name] = originals[name]
        }
      }
    }
  }
}

export async function patchXiaoyao ({ cwd = process.cwd(), client, config, stats } = {}) {
  if (!config?.adapters?.xiaoyao?.enabled) return { patched: false, reason: 'disabled' }
  const root = path.join(cwd, 'plugins', 'xiaoyao-cvs-plugin', 'model')
  const targets = [
    { name: 'login', file: path.join(root, 'mhyTopUpLogin.js') },
    { name: 'user', file: path.join(root, 'user.js') }
  ]
  const present = targets.filter(target => fs.existsSync(target.file))
  if (!present.length) return { patched: false, reason: 'not-installed', files: targets.map(t => t.file) }

  const results = []
  for (const target of present) {
    let mod
    try {
      // 不能带 query：必须命中 xiaoyao 自己已加载的同一个模块实例，否则改的是另一个 class。
      mod = await import(pathToFileURL(target.file).href)
    } catch (error) {
      log.warn(`[xiaoyao] 载入 ${path.basename(target.file)} 失败，跳过该入口：${errorMessage(error)}`)
      results.push({ ...target, patched: false, reason: 'import-failed', error: errorMessage(error) })
      continue
    }
    const result = patchXiaoyaoClass(mod?.default, client, {
      fallbackManual: config.adapters.xiaoyao.fallbackManual !== false,
      features: config.adapters.xiaoyao,
      stats
    })
    results.push({ ...target, ...result })
  }

  const patched = results.filter(result => result.patched)
  if (!patched.length) {
    const importFailed = results.find(result => result.reason === 'import-failed')
    const disabled = results.some(result => result.reason === 'features-disabled')
    return {
      patched: false,
      reason: importFailed ? 'import-failed' : disabled ? 'features-disabled' : 'no-crack-geetest',
      files: results.map(result => result.file),
      results
    }
  }

  return {
    patched: true,
    reason: 'patched',
    methods: [...new Set(patched.flatMap(result => result.methods || []))],
    files: patched.map(result => result.file),
    results,
    unpatch () {
      for (const result of patched) {
        if (typeof result.unpatch === 'function') result.unpatch()
      }
    }
  }
}
