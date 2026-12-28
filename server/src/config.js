const MIN_SECRET_LENGTH = 32;

// Reads settings from the environment and stops early when one is missing or wrong.
export function loadConfig(env = process.env) {
  if (!env.MONGO_URL) throw new Error('MONGO_URL is missing, see .env.example');
  if (!env.JWT_SECRET || env.JWT_SECRET.length < MIN_SECRET_LENGTH) {
    throw new Error(`JWT_SECRET must have at least ${MIN_SECRET_LENGTH} characters`);
  }

  const port = Number(env.PORT || 4000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be a number from 1 to 65535');
  }

  return {
    mongoUrl: env.MONGO_URL,
    jwtSecret: env.JWT_SECRET,
    host: env.HOST || '127.0.0.1',
    port,
    secureCookies: env.NODE_ENV === 'production',
    trustProxy: env.TRUST_PROXY || 'loopback',
  };
}
