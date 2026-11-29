import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { MAVerifyError } from './errors.js'

const DEFAULT_FILE = fileURLToPath(new URL('../config/default.json', import.meta.url))

export function readDefaultConfig () {
  return JSON.parse(fs.readFileSync(DEFAULT_FILE, 'utf8'))
}

function isPlainObject (value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function deepMerge (base, patch) {
  if (!isPlainObject(patch)) return clone(base)
  const out = clone(base)
  for (const [key, value] of Object.entries(patch)) {
    if (isPlainObject(value) && isPlainObject(out[key])) {
      out[key] = deepMerge(out[key], value)
    } else if (value !== undefined) {
      out[key] = clone(value)
    }
  }
  return out
}

function clone (value) {
  return value === undefined ? value : JSON.parse(JSON.stringify(value))
}

export function configPath (cwd = process.cwd(), env = process.env) {
  return env.MAVERIFY_CONFIG
    ? path.resolve(cwd, env.MAVERIFY_CONFIG)
    : path.join(cwd, 'data', 'MAVerify-Plugin', 'config.json')
}

export function ensureConfigFile (file = configPath()) {
  if (fs.existsSync(file)) return false
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${JSON.stringify(readDefaultConfig(), null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  return true
}

function assertBoolean (value, name) {
  if (typeof value !== 'boolean') throw new MAVerifyError('CONFIG', `${name} 必须是布尔值`)
}

export function validateConfig (config) {
  if (!isPlainObject(config)) throw new MAVerifyError('CONFIG', '配置必须是 JSON 对象')
  if (typeof config.enabled !== 'boolean') throw new MAVerifyError('CONFIG', 'enabled 必须是布尔值')

  const api = config.api
  if (!isPlainObject(api)) throw new MAVerifyError('CONFIG', 'api 配置缺失')

  let url
  try {
    url = new URL(String(api.url || ''))
  } catch {
    throw new MAVerifyError('CONFIG', 'api.url 不是合法 URL')
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new MAVerifyError('CONFIG', 'api.url 只支持 http/https')
  }
  if (url.username || url.password) {
    throw new MAVerifyError('CONFIG', 'api.url 不能包含账号密码')
  }
  if (typeof api.key !== 'string' || api.key.length > 500) {
    throw new MAVerifyError('CONFIG', 'api.key 必须是字符串（不超过 500 字符）')
  }
  if (!['single', 'refresh'].includes(api.challengeMode)) {
    throw new MAVerifyError('CONFIG', 'api.challengeMode 只支持 single 或 refresh')
  }
  const timeoutMs = Number(api.timeoutMs)
  if (!Number.isFinite(timeoutMs) || timeoutMs < 5000 || timeoutMs > 180000) {
    throw new MAVerifyError('CONFIG', 'api.timeoutMs 必须在 5000–180000 之间')
  }
  api.timeoutMs = Math.round(timeoutMs)

  const maxConcurrent = Number(api.maxConcurrent)
  if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1 || maxConcurrent > 8) {
    throw new MAVerifyError('CONFIG', 'api.maxConcurrent 必须是 1–8 的整数')
  }
  api.maxConcurrent = maxConcurrent

  if (typeof api.accountParam !== 'boolean') throw new MAVerifyError('CONFIG', 'api.accountParam 必须是布尔值')

  if (!isPlainObject(config.behavior)) throw new MAVerifyError('CONFIG', 'behavior 配置缺失')
  assertBoolean(config.behavior.isHigh, 'behavior.isHigh')
  assertBoolean(config.behavior.replyOnFailure, 'behavior.replyOnFailure')

  if (!isPlainObject(config.adapters)) throw new MAVerifyError('CONFIG', 'adapters 配置缺失')
  const genshinMiao = config.adapters.genshinMiao
  if (!isPlainObject(genshinMiao)) throw new MAVerifyError('CONFIG', 'adapters.genshinMiao 配置缺失')
  assertBoolean(genshinMiao.enabled, 'adapters.genshinMiao.enabled')

  const xiaoyao = config.adapters.xiaoyao
  if (!isPlainObject(xiaoyao)) throw new MAVerifyError('CONFIG', 'adapters.xiaoyao 配置缺失')
  assertBoolean(xiaoyao.enabled, 'adapters.xiaoyao.enabled')
  assertBoolean(xiaoyao.login, 'adapters.xiaoyao.login')
  assertBoolean(xiaoyao.bbs, 'adapters.xiaoyao.bbs')
  assertBoolean(xiaoyao.sign, 'adapters.xiaoyao.sign')
  assertBoolean(xiaoyao.fallbackManual, 'adapters.xiaoyao.fallbackManual')

  if (!isPlainObject(config.stats)) throw new MAVerifyError('CONFIG', 'stats 配置缺失')
  assertBoolean(config.stats.enabled, 'stats.enabled')
  const keep = Number(config.stats.keep)
  if (!Number.isInteger(keep) || keep < 20 || keep > 2000) {
    throw new MAVerifyError('CONFIG', 'stats.keep 必须是 20–2000 的整数')
  }
  config.stats.keep = keep

  return config
}

/** 兼容 1.0.2 及以前的 adapters.mys 布尔开关。 */
function migrateLegacyConfig (raw) {
  if (!isPlainObject(raw)) return raw
  const adapters = raw.adapters
  if (!isPlainObject(adapters)) return raw
  if (typeof adapters.mys === 'boolean' && !isPlainObject(adapters.genshinMiao)) {
    adapters.genshinMiao = { enabled: adapters.mys }
  }
  delete adapters.mys
  return raw
}

export function loadConfig (options = {}) {
  const cwd = options.cwd || process.cwd()
  const env = options.env || process.env
  const file = configPath(cwd, env)
  const created = ensureConfigFile(file)
  let parsed
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    throw new MAVerifyError('CONFIG', `读取 ${file} 失败：${error.message}`, { cause: error })
  }
  const config = validateConfig(deepMerge(readDefaultConfig(), migrateLegacyConfig(parsed)))
  return { config, file, created }
}

/** 用于日志和 #游戏验证状态，隐藏 key。 */
export function redactedApiUrl (config) {
  const url = new URL(config.api.url)
  if (config.api.key) url.searchParams.set('key', '***')
  else if (url.searchParams.has('key')) url.searchParams.set('key', '***')
  return url.toString()
}

