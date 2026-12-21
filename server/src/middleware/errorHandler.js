import { ZodError } from 'zod';
import { HttpError } from '../utils/HttpError.js';

const DUPLICATE_KEY = 11000;

export function notFound(req, _res, next) {
  next(new HttpError(404, `No route for ${req.method} ${req.path}`));
}

// Turns every error into { error, details? }. Express needs all four parameters.
export function errorHandler(err, _req, res, next) {
  if (res.headersSent) return next(err);

  if (err instanceof ZodError) {
    const details = err.issues.map((issue) => ({
      field: issue.path.join('.'),
      message: issue.message,
    }));
    return res.status(400).json({ error: 'Invalid input', details });
  }
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err.code === DUPLICATE_KEY) {
    const field = Object.keys(err.keyPattern ?? {}).at(-1) ?? 'value';
    return res.status(409).json({ error: `This ${field} is already in use` });
  }
  // Errors from express.json(), such as broken JSON or a body that is too large.
  if (err.expose && err.status) return res.status(err.status).json({ error: err.message });

  // Anything else is our bug. Log it, but do not show details to the caller.
  console.error(err);
  return res.status(500).json({ error: 'Something went wrong' });
}
