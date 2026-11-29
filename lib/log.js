const hasGlobalLogger = () => globalThis.logger && typeof globalThis.logger.mark === 'function'

function redact (text) {
  return String(text ?? '')
    .replace(/([?&]key=)[^&\s]+/gi, '$1***')
    .replace(/("?key"?\s*[:=]\s*")[^"]+(")/gi, '$1***$2')
}

function write (level, message) {
  const line = redact(message)
  if (hasGlobalLogger()) {
    const logger = globalThis.logger
    const fn = typeof logger[level] === 'function' ? logger[level] : logger.mark
    fn.call(logger, `[MAVerify] ${line}`)
    return
  }
  const method = level === 'error' ? 'error' : level === 'warn' ? 'warn' : 'log'
  console[method](`[MAVerify] ${line}`)
}

export const log = {
  info: message => write('info', message),
  mark: message => write('mark', message),
  warn: message => write('warn', message),
  error: message => write('error', message),
  debug: message => {
    if (process.env.MAVERIFY_DEBUG === '1') write('debug', message)
  }
}
