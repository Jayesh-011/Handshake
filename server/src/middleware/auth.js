import jwt from 'jsonwebtoken';
import { Agent } from '../models/Agent.js';
import { Project } from '../models/Project.js';
import { User } from '../models/User.js';
import { debug } from '../utils/debug.js';
import { HttpError } from '../utils/HttpError.js';
import { objectId } from './validate.js';

const COOKIE_NAME = 'handshake_session';
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;

const cookieOptions = (secure) => ({ httpOnly: true, sameSite: 'strict', secure, path: '/' });

export function startSession(res, user, { jwtSecret, secureCookies }) {
  const token = jwt.sign({}, jwtSecret, { subject: user.id, expiresIn: SESSION_MS / 1000 });
  res.cookie(COOKIE_NAME, token, { ...cookieOptions(secureCookies), maxAge: SESSION_MS });
}

export function endSession(res, { secureCookies }) {
  res.clearCookie(COOKIE_NAME, cookieOptions(secureCookies));
}

function readSessionCookie(cookieHeader) {
  const pair = (cookieHeader ?? '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${COOKIE_NAME}=`));
  return pair?.slice(COOKIE_NAME.length + 1);
}

// Returns the dev who owns this login cookie, or null.
export async function findDev(cookieHeader, jwtSecret) {
  let userId;
  try {
    const token = readSessionCookie(cookieHeader) ?? '';
    userId = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] }).sub;
  } catch {
    return null;
  }
  const user = await User.findById(userId);
  debug('findDev', 'out:', user ? user.id : 'user no longer exists');
  return user;
}

// Returns the project if this user is a member, or null.
export async function findProjectOf(userId, projectId) {
  const id = objectId.safeParse(projectId);
  const project = id.success ? await Project.findById(id.data) : null;
  return project?.isMember(userId) ? project : null;
}

// For people. Accepts only the login cookie, so an agent token can never approve anything.
export const requireDev = ({ jwtSecret }) =>
  async function checkDev(req, _res, next) {
    req.user = await findDev(req.headers.cookie, jwtSecret);
    if (!req.user) throw new HttpError(401, 'Please log in');
    next();
  };

// For agents. Accepts only "Authorization: Bearer hs_...".
export async function requireAgent(req, _res, next) {
  const [, token] = /^Bearer (hs_\S+)$/.exec(req.headers.authorization ?? '') ?? [];
  req.agent = token ? await Agent.findByToken(token) : null;
  if (!req.agent) throw new HttpError(401, 'Agent token is missing, wrong or revoked');
  next();
}

// Loads the project in the URL. Outsiders get 404, so they cannot learn which projects exist.
export async function requireMember(req, _res, next) {
  req.project = await findProjectOf(req.user.id, req.params.projectId);
  if (!req.project) throw new HttpError(404, 'Project not found');
  next();
}
