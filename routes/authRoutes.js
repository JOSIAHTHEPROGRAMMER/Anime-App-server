import { createHash } from 'node:crypto';
import { authenticate } from '../middlewares/authMiddleware.js';
import { register, login, getMe, updateMe, uploadAvatar } from '../controllers/authController.js';

// These limits are per client address, and the website's own server makes most
// of these calls, so many visitors can share one address. They are generous
// enough for that. Login also gets a stricter per-account limit inside the
// controller, which is the real guard against password guessing.
const LOGIN_MAX = Number(process.env.RATE_LIMIT_LOGIN_MAX) || 30;
const REGISTER_MAX = Number(process.env.RATE_LIMIT_REGISTER_MAX) || 15;
const AVATAR_MAX = Number(process.env.RATE_LIMIT_AVATAR_MAX) || 10;

/**
 * Uploads are keyed on the signed-in session, not the address, so one shared
 * address can't use up everyone's uploads. Only a hash of the token is kept in
 * memory. A request with no token falls back to the address.
 */
function avatarKey(request) {
  const header = request.headers.authorization;

  return header
    ? `avatar:${createHash('sha256').update(header).digest('hex').slice(0, 32)}`
    : `avatar-ip:${request.ip}`;
}

export default async function authRoutes(app) {
  app.post('/register', {
    config: {
      rateLimit: { max: REGISTER_MAX, timeWindow: '1 hour', groupId: 'auth-register' },
    },
  }, register);

  app.post('/login', {
    config: {
      rateLimit: { max: LOGIN_MAX, timeWindow: '15 minutes', groupId: 'auth-login' },
    },
  }, login);

  app.get('/me', { preHandler: authenticate }, getMe);
  app.patch('/me', { preHandler: authenticate }, updateMe);

  app.post('/upload-avatar', {
    preHandler: authenticate,
    config: {
      rateLimit: {
        max: AVATAR_MAX,
        timeWindow: '1 hour',
        groupId: 'auth-avatar',
        keyGenerator: avatarKey,
      },
    },
  }, uploadAvatar);
}