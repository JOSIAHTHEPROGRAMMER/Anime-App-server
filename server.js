import Fastify from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import 'dotenv/config';

import connectDB from './configs/db.js';

import authRoutes from './routes/authRoutes.js';
import watchlistRoutes from './routes/watchlistRoutes.js';
import reviewRoutes from './routes/reviewRoutes.js';
import socialRoutes from './routes/socialRoutes.js';
import recsRoutes from './routes/recommendationsRoutes.js';
import animeRoutes from './routes/animeRoutes.js';

// Browsers call the API directly for a few public reads (search suggestions,
// the random-anime button). List the site's own origins here, comma separated,
// with no trailing slash, for example https://my-site.vercel.app. Left unset,
// any origin is allowed, as before.
const ALLOWED_ORIGINS = (process.env.CORS_ORIGINS ?? '')
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);

// Requests allowed per client address per minute. This is a backstop against
// floods, not a per-visitor limit: the website's own server makes most calls,
// so many visitors can share one address. Keep it generous, and raise it with
// RATE_LIMIT_MAX if real traffic ever trips it.
const RATE_LIMIT_MAX = Number(process.env.RATE_LIMIT_MAX) || 600;

async function buildApp() {
  // Fail with a clear message, not a confusing plugin error further down.
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET is not set');
  }

  await connectDB();

  const app = Fastify({
    logger: true,
    // Behind Vercel the real client address is in X-Forwarded-For.
    trustProxy: Boolean(process.env.VERCEL),
  });

  try {
    app.setErrorHandler((error, request, reply) => {
      const status = error.statusCode >= 400 ? error.statusCode : 500;

      if (status >= 500) {
        // Details stay in the log, never in the response.
        request.log.error({ err: error }, 'Unhandled error');

        return reply.code(500).send({ error: 'Internal Server Error' });
      }

      return reply.code(status).send({ error: error.message });
    });

    await app.register(cors, {
      origin: ALLOWED_ORIGINS.length > 0 ? ALLOWED_ORIGINS : true,
      // No credentials: the session cookie belongs to the frontend's own
      // domain, and the API only ever reads a bearer token from a header.
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    });

    // Registered after CORS, so browser preflight checks are answered first,
    // and before the routes, so every route is covered.
    await app.register(rateLimit, {
      max: RATE_LIMIT_MAX,
      timeWindow: '1 minute',
      // A broken counter must never take the API down with it.
      skipOnError: true,
      errorResponseBuilder: (_request, context) => {
        const message = `Too many requests. Try again in ${context.after}.`;

        return { statusCode: 429, error: message, message };
      },
    });

    // Unknown paths count against the limit too, so they can't be used to
    // probe for valid ones for free.
    app.setNotFoundHandler(
      { preHandler: app.rateLimit() },
      (request, reply) => reply.code(404).send({ error: 'Not found' }),
    );

    await app.register(jwt, {
      secret: process.env.JWT_SECRET,
    });

    await app.register(multipart, {
      limits: {
        fileSize: 5 * 1024 * 1024,
        files: 1,
      },
    });

    app.decorate('authenticate', async (request, reply) => {
      try {
        await request.jwtVerify();
      } catch {
        return reply.code(401).send({ error: 'Unauthorized' });
      }
    });

    // Health checks shouldn't use up anyone's budget.
    app.get('/', { config: { rateLimit: false } }, async () => ({
      message: 'WGWAnime API is live',
    }));

    app.register(authRoutes, { prefix: '/api/auth' });
    app.register(watchlistRoutes, { prefix: '/api/watchlist' });
    app.register(reviewRoutes, { prefix: '/api/reviews' });
    app.register(socialRoutes, { prefix: '/api/social' });
    app.register(recsRoutes, { prefix: '/api/recommendations' });
    app.register(animeRoutes, { prefix: '/api' });

    await app.ready();

    return app;
  } catch (error) {
    await app.close().catch(() => { });

    throw error;
  }
}

/** @type {Promise<import('fastify').FastifyInstance> | null} */
let appPromise = null;

// Every caller shares one startup, so simultaneous first requests can't each
// try to register plugins. A failed attempt is forgotten, so the next request
// builds a fresh app instead of reusing a half-built one.
function getApp() {
  if (!appPromise) {
    appPromise = buildApp().catch((error) => {
      appPromise = null;

      throw error;
    });
  }

  return appPromise;
}

export default async function handler(req, res) {
  try {
    const app = await getApp();

    app.server.emit('request', req, res);
  } catch (error) {
    console.error('[server] startup failed:', error);

    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Internal Server Error' }));
    }
  }
}

if (!process.env.VERCEL) {
  try {
    const app = await getApp();

    await app.listen({
      port: Number(process.env.PORT) || 3000,
      host: '0.0.0.0',
    });
  } catch (error) {
    console.error('[server] could not start:', error);
    process.exit(1);
  }
}