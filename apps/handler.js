import plugin from '../../../lib/plugins/plugin.js'
import { getRuntime } from '../lib/bootstrap.js'
import { handleMysCaptcha } from '../lib/mysCaptcha.js'

/**
 * Yunzai-genshin / miao-plugin 在 MysInfo.checkCode 里遇到 1034/10035
 * 会调用 Handler `mys.req.err`。注册同 key 即可接管，不需要改宿主插件。
 */
export default class MAVerifyHandler extends plugin {
  constructor (e) {
    super({
      name: 'MAVerify-验证码接管',
      dsc: '游戏查询遇到验证码时调用游戏验证程序',
      event: 'message',
      priority: 1,
      rule: [],
      handler: {
        mysReqErr: {
          key: 'mys.req.err',
          fn: 'onMysReqErr',
          priority: 1
        }
      }
    })
    this.e = e
  }

  async onMysReqErr (e, args, rejectHandler) {
    const handled = await handleMysCaptcha({
      e,
      args,
      runtime: getRuntime()
    })
    // 未接管（未启用/非国服/失败）时放行给后续 mys.req.err Handler。
    if (!handled && typeof rejectHandler === 'function') rejectHandler('MAVerify 未完成接管')
    return handled
  }
}
