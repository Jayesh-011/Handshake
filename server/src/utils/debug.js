// Set DEBUG=1 to see these logs. Never pass passwords, tokens or hashes.
export function debug(fn, ...args) {
  if (process.env.DEBUG) console.log(`[DEBUG][${fn}]`, ...args);
}
