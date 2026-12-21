import { Router } from 'express';
import { endSession, findDev, requireDev, startSession } from '../middleware/auth.js';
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
    const matches = await (user ? user.verifyPassword(password) : User.verifyNobody(password));
    if (!matches) {
      throw new HttpError(401, 'Wrong email or password');
    }
    startSession(res, user, options);
    res.json({ user });
  });

  // Ends the sessions of this dev on all devices, so a copied cookie stops working too.
  router.post('/logout', async (req, res) => {
    const user = await findDev(req.headers.cookie, options.jwtSecret);
    await user?.endSessions();
    endSession(res, options);
    res.status(204).end();
  });

  router.get('/me', requireDev(options), (req, res) => res.json({ user: req.user }));

  return router;
}
