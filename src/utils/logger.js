/**
 * Lightweight structured logger.
 * Wraps console with timestamps and coloured level prefixes.
 * Keeps things simple — no external dependency needed.
 */

const LEVELS = {
  info:  { label: 'INFO ',  fn: console.log },
  warn:  { label: 'WARN ',  fn: console.warn },
  error: { label: 'ERROR',  fn: console.error },
  debug: { label: 'DEBUG',  fn: console.debug },
};

function format(level, message, meta) {
  const timestamp = new Date().toISOString();
  const prefix = `[${timestamp}] [${LEVELS[level].label}]`;
  if (meta !== undefined) {
    return `${prefix} ${message} ${typeof meta === 'string' ? meta : JSON.stringify(meta)}`;
  }
  return `${prefix} ${message}`;
}

const logger = {
  info:  (msg, meta) => LEVELS.info.fn(format('info', msg, meta)),
  warn:  (msg, meta) => LEVELS.warn.fn(format('warn', msg, meta)),
  error: (msg, meta) => LEVELS.error.fn(format('error', msg, meta)),
  debug: (msg, meta) => LEVELS.debug.fn(format('debug', msg, meta)),
};

export default logger;
