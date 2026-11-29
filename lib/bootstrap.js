import path from 'node:path'
import { loadConfig, redactedApiUrl } from './config.js'
import { MAVerifyClient } from './maClient.js'
import { Stats } from './stats.js'
import { patchXiaoyao } from './adapters/xiaoyao.js'
import { log } from './log.js'
import { errorMessage } from './errors.js'

let current = null
const XIAOYAO_UNPATCH = Symbol.for('maverify.xiaoyao.unpatch')

function dataDir (cwd) {
  return path.join(cwd, 'data', 'MAVerify-Plugin')
}

function publicService (runtime) {
  return {
    version: '1.1.0',
    get ready () {
      return runtime.ready
    },
    get error () {
      return runtime.error
    },
    solve: options => {
      if (!runtime.ready) return Promise.reject(new Error(runtime.error || 'MAVerify 未初始化'))
      return runtime.client.solve(options)
    },
    health: () => {
      if (!runtime.ready) return Promise.reject(new Error(runtime.error || 'MAVerify 未初始化'))
      return runtime.client.health()
    },
    stats: () => runtime.stats.snapshot(),
    status: () => describe(runtime)
  }
}

function describe (runtime) {
  if (!runtime.ready) {
    return { ready: false, error: runtime.error || '未初始化' }
  }
  return {
    ready: true,
    version: '1.1.0',
    enabled: runtime.config.enabled,
    api: redactedApiUrl(runtime.config),
    challengeMode: runtime.config.api.challengeMode,
    legacyEndpoint: runtime.client.legacy,
    configFile: runtime.configFile,
    adapters: {
      genshinMiao: runtime.config.adapters.genshinMiao,
      xiaoyao: {
        enabled: runtime.config.adapters.xiaoyao.enabled,
        features: {
          login: runtime.config.adapters.xiaoyao.login,
          bbs: runtime.config.adapters.xiaoyao.bbs,
          sign: runtime.config.adapters.xiaoyao.sign
        },
        last: runtime.adapters.xiaoyao
      }
    },
    stats: runtime.stats.snapshot()
  }
}

function unpatchPreviousXiaoyao () {
  const unpatch = globalThis[XIAOYAO_UNPATCH]
  if (typeof unpatch !== 'function') return
  try { unpatch() } catch { /* 旧模块可能已卸载 */ }
  delete globalThis[XIAOYAO_UNPATCH]
}

async function configure (runtime) {
  unpatchPreviousXiaoyao()
  runtime.adapters.xiaoyao = await patchXiaoyao({
    cwd: runtime.cwd,
    client: runtime.client,
    config: runtime.config,
    stats: runtime.stats
  })
  if (runtime.adapters.xiaoyao.patched) {
    if (typeof runtime.adapters.xiaoyao.unpatch === 'function') {
      globalThis[XIAOYAO_UNPATCH] = runtime.adapters.xiaoyao.unpatch
    }
    log.mark(`[xiaoyao] 已接管验证码入口：${runtime.adapters.xiaoyao.methods?.join('/') || '验证码'}`)
  }
}

export async function start () {
  if (current) return current
  const cwd = process.cwd()
  let loaded
  try {
    loaded = loadConfig({ cwd })
  } catch (error) {
    const runtime = {
      ready: false,
      error: errorMessage(error),
      cwd,
      config: null,
      adapters: {},
      stats: new Stats({ file: path.join(dataDir(cwd), 'stats.json'), enabled: false })
    }
    runtime.service = publicService(runtime)
    globalThis.MAVerify = runtime.service
    current = runtime
    log.error(`初始化失败：${runtime.error}`)
    return runtime
  }

  const runtime = {
    ready: true,
    error: '',
    cwd,
    config: loaded.config,
    configFile: loaded.file,
    adapters: {}
  }
  runtime.stats = new Stats({
    file: path.join(dataDir(cwd), 'stats.json'),
    keep: loaded.config.stats.keep,
    enabled: loaded.config.stats.enabled
  })
  runtime.client = new MAVerifyClient(loaded.config)
  runtime.service = publicService(runtime)

  try {
    await configure(runtime)
  } catch (error) {
    runtime.error = errorMessage(error)
    log.error(`适配器初始化失败（插件仍会加载）：${runtime.error}`)
  }

  globalThis.MAVerify = runtime.service
  current = runtime
  log.mark(`已加载，接口：${redactedApiUrl(runtime.config)}${loaded.created ? '（已生成默认配置）' : ''}`)
  return runtime
}

export function getRuntime () {
  if (!current) throw new Error('MAVerify 尚未初始化')
  return current
}

export async function reload () {
  if (current?.adapters?.xiaoyao?.unpatch) current.adapters.xiaoyao.unpatch()
  current = null
  return await start()
}
