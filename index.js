import { start } from './lib/bootstrap.js'

const runtime = await start()

const { default: MAVerifyAdmin } = await import('./apps/admin.js')
const { default: MAVerifyHandler } = await import('./apps/handler.js')

/** Yunzai 插件加载器读取 apps 中的插件类。 */
export const apps = {
  maVerifyAdmin: MAVerifyAdmin,
  maVerifyHandler: MAVerifyHandler
}

export const MAVerify = runtime.service

export default { apps, MAVerify }
