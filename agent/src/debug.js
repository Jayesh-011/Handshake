// Set DEBUG=1 to see these logs. They go to stderr, because stdout carries the data
// that Claude Code reads. Never pass tokens.
export function debug(fn, ...args) {
  if (process.env.DEBUG) console.error(`[DEBUG][${fn}]`, ...args);
}
