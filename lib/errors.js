/**
 * 统一错误类型。
 *
 * code:
 * - CONFIG           配置错误
 * - NETWORK          网络错误
 * - TIMEOUT          超时
 * - API              游戏验证程序返回失败
 * - INVALID_RESPONSE 返回结构不合法
 * - QUEUE            并发队列等待超时
 * - UNSUPPORTED      当前环境不支持（如国际服）
 */
export class MAVerifyError extends Error {
  constructor (code, message, options = {}) {
    super(message, options)
    this.name = 'MAVerifyError'
    this.code = code
    this.retryable = options.retryable ?? false
    this.cause = options.cause
  }
}

export function errorMessage (error) {
  if (!error) return '未知错误'
  if (typeof error === 'string') return error
  return String(error.message || error)
}

export function toUserMessage (error) {
  const message = errorMessage(error)
  if (error?.code === 'TIMEOUT') return '游戏验证请求超时，请稍后重试'
  if (error?.code === 'API') return `游戏验证程序返回失败：${message}`
  if (error?.code === 'NETWORK') return `无法连接游戏验证程序：${message}`
  if (error?.code === 'UNSUPPORTED') return message
  if (error?.code === 'CONFIG') return `插件配置有误：${message}`
  return message
}
