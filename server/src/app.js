import { fileURLToPath } from 'node:url';
import express from 'express';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import { agentRoutes } from './routes/agentRoutes.js';
import { authRoutes } from './routes/authRoutes.js';
import { projectRoutes } from './routes/projectRoutes.js';
import { DOWNLOADS_DIR, DOWNLOADS_PATH } from './utils/installer.js';

// Requests allowed per minute: login attempts per IP, and writes per agent.
const DEFAULT_LIMITS = { auth: 20, agentWrites: 30 };

// The built React app. Without a build, only the API works.
const CLIENT_DIR = fileURLToPath(new URL('../../client/dist', import.meta.url));

// Builds the app without starting it, so tests can run it on any port.
// onProjectChange(projectId) is called after every write to a project.
export function createApp({
  jwtSecret,
  secureCookies = false,
  trustProxy = 'loopback',
  limits = {},
  onProjectChange = () => {},
}) {
  const options = {
    jwtSecret,
    secureCookies,
    limits: { ...DEFAULT_LIMITS, ...limits },
    onProjectChange,
  };

  const app = express();
  app.disable('x-powered-by');
  // Which proxies may tell us the visitor's IP, so the login limit counts per visitor.
  // Tailscale runs on this PC, which is the default. In Docker, the proxy is another container.
  app.set('trust proxy', trustProxy);
  app.use(express.json({ limit: '50kb' }));

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/auth', authRoutes(options));
  app.use('/api/projects', projectRoutes(options));
  app.use('/api/agent', agentRoutes(options));
  // Public, like the web page: the package holds only the agent code, no tokens.
  app.use(DOWNLOADS_PATH, express.static(DOWNLOADS_DIR));

  app.use(express.static(CLIENT_DIR));

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
