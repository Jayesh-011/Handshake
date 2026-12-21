import { Router } from 'express';
import { endSession, requireDev, startSession } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { schemas, validate } from '../middleware/validate.js';
import { User } from '../models/User.js';
import { HttpError } from '../utils/HttpError.js';

// Login and account routes for devs: /api/auth
export function authRoutes(options) {
  const router = Router();
  const limit = rateLimit({ max: options.limits.auth, keyOf: (req) => req.ip });

  router.post('/register', limit, validate(schemas.register), async (req, res) => {
    const { name, email, password } = req.body;
    const user = new User({ name, email });
    await user.setPassword(password);
    await user.save();
    startSession(res, user, options);
    res.status(201).json({ user });
  });

  router.post('/login', limit, validate(schemas.login), async (req, res) => {
    const { email, password } = req.body;
    const user = await User.findOne({ email }).select('+passwordHash');
    // Same answer for both cases, so it does not tell which emails exist.
    if (!user || !(await user.verifyPassword(password))) {
      throw new HttpError(401, 'Wrong email or password');
    }
    startSession(res, user, options);
    res.json({ user });
  });

  router.post('/logout', (_req, res) => {
    endSession(res, options);
    res.status(204).end();
  });

  router.get('/me', requireDev(options), (req, res) => res.json({ user: req.user }));

  return router;
}
