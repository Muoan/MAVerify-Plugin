import plugin from '../../../lib/plugins/plugin.js'
import { getRuntime, reload } from '../lib/bootstrap.js'
import { toUserMessage } from '../lib/errors.js'

const HELP = [
  '【MAVerify 游戏验证】',
  '配置：data/MAVerify-Plugin/config.json（改完发 #游戏验证重载）',
  '#游戏验证状态    查看接口、接管开关与今日统计',
  '#游戏验证统计    查看成功率和最近记录',
  '#游戏验证测试    检查 MA-MYS 服务是否在线',
  '#游戏验证重载    重新读取配置并重装适配器',
  '#游戏验证帮助    显示本帮助',
  '',
  '说明：Yunzai-genshin / miao-plugin 通过 mys.req.err 自动接管；',
  'xiaoyao 登录 / 社区签到 / 游戏签到验证码为实验性接管。'
].join('\n')

function maskApi (api) {
  return String(api || '').replace(/([?&]key=)[^&]*/gi, '$1***')
}

function adapterReason (reason) {
  return {
    patched: '已接管',
    'already-patched': '已接管',
    'not-installed': '未安装',
    disabled: '已关闭',
    'import-failed': '载入失败',
    'no-crack-geetest': '版本不匹配',
    'features-disabled': '功能已关闭'
  }[reason] || reason || '未接管'
}

export default class MAVerifyAdmin extends plugin {
  constructor (e) {
    super({
      name: 'MAVerify-游戏验证管理',
      dsc: '查看游戏验证状态与统计',
      event: 'message',
      priority: 5000,
      rule: [
        {
          reg: /^#?游戏验证(状态|统计|测试|重载|帮助)$/,
          fnc: 'handle'
        }
      ]
    })
    this.e = e
  }

  async handle () {
    const action = /^#?游戏验证(状态|统计|测试|重载|帮助)$/.exec(this.e.msg || '')?.[1]
    if (!action) return false
    if (action === '帮助') {
      await this.reply(HELP)
      return true
    }
    if (!this.e.isMaster) {
      await this.reply('只有主人可以使用游戏验证管理命令')
      return true
    }

    const runtime = getRuntime()
    if (action === '状态') {
      await this.reply(this.statusText(runtime))
      return true
    }
    if (action === '统计') {
      await this.reply(this.statsText(runtime))
      return true
    }
    if (action === '测试') {
      await this.reply(await this.testText(runtime))
      return true
    }
    if (action === '重载') {
      const next = await reload()
      await this.reply(next.ready ? 'MAVerify 配置已重载，适配器已重新安装' : `重载失败：${next.error}`)
      return true
    }
    return false
  }

  statusText (runtime) {
    if (!runtime.ready) return `MAVerify 未就绪：${runtime.error}`
    const status = runtime.service.status()
    const lines = [
      '【MAVerify 状态】',
      `版本：${status.version}`,
      `插件：${status.enabled ? '已启用' : '已关闭'}`,
      `接口：${status.api}`,
      `挑战模式：${status.challengeMode === 'refresh' ? (status.legacyEndpoint ? 'refresh（旧版接口，实际 single）' : 'refresh（自动重新挑战）') : 'single（单次挑战）'}`,
      `配置：${status.configFile}`,
      `Yunzai-genshin / miao 适配：${status.adapters.genshinMiao.enabled ? '开启' : '关闭'}（mys.req.err）`,
      `xiaoyao 适配：${status.adapters.xiaoyao.enabled ? '开启' : '关闭'}（${status.adapters.xiaoyao.last?.patched ? (status.adapters.xiaoyao.last.methods?.join('/') || '已接管') : adapterReason(status.adapters.xiaoyao.last?.reason)}）`,
      `  xiaoyao 功能：登录 ${status.adapters.xiaoyao.features.login ? '开' : '关'} / 社区 ${status.adapters.xiaoyao.features.bbs ? '开' : '关'} / 游戏签到 ${status.adapters.xiaoyao.features.sign ? '开' : '关'}`,
      `今日：成功 ${status.stats.today.ok} / 失败 ${status.stats.today.fail}`,
      `累计：成功 ${status.stats.totals.ok} / 失败 ${status.stats.totals.fail}（${status.stats.rate}%）`
    ]
    return lines.join('\n')
  }

  statsText (runtime) {
    if (!runtime.ready) return `MAVerify 未就绪：${runtime.error}`
    const stats = runtime.service.stats()
    const types = Object.entries(stats.byType)
      .sort((a, b) => b[1].total - a[1].total)
      .slice(0, 6)
      .map(([type, item]) => `  ${type}: ${item.ok}/${item.total}`)
    const recent = stats.recent.slice(0, 6).map(item => {
      const time = item.at ? new Date(item.at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '-'
      return `  ${time} ${item.ok ? '✅' : '❌'} ${item.type}${item.uid ? ` UID:${item.uid}` : ''}${item.ms ? ` ${item.ms}ms` : ''}${item.error ? ` ${item.error}` : ''}`
    })
    return [
      '【MAVerify 统计】',
      `累计：${stats.totals.total} 次，成功 ${stats.totals.ok}，失败 ${stats.totals.fail}，成功率 ${stats.rate}%`,
      `今日：${stats.today.total} 次，成功 ${stats.today.ok}，失败 ${stats.today.fail}`,
      types.length ? `按类型：\n${types.join('\n')}` : '按类型：暂无数据',
      recent.length ? `最近：\n${recent.join('\n')}` : '最近：暂无记录'
    ].join('\n')
  }

  async testText (runtime) {
    if (!runtime.ready) return `MAVerify 未就绪：${runtime.error}`
    try {
      const health = await runtime.client.health()
      const types = health?.types ? Object.entries(health.types).filter(([, v]) => v).map(([k]) => k).join('/') : '未知'
      return [
        '【MA-MYS 健康检查】',
        `状态：${health?.status || '未知'}，版本：${health?.version || '未知'}`,
        `题型：${types}`,
        `模式：${(health?.challengeModes || []).join('/') || '未知'}（默认 ${health?.defaultChallengeMode || '未知'}）`,
        `并发：${JSON.stringify(health?.concurrency || {})}`,
        `接口：${maskApi(runtime.config.api.url)}`
      ].join('\n')
    } catch (error) {
      return `连接失败：${toUserMessage(error)}`
    }
  }
}
