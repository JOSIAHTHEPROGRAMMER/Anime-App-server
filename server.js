
import Fastify from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import multipart from '@fastify/multipart';
import 'dotenv/config';

import connectDB from './configs/db.js';

import authRoutes from './routes/authRoutes.js';
import watchlistRoutes from './routes/watchlistRoutes.js';
import reviewRoutes from './routes/reviewRoutes.js';
import socialRoutes from './routes/socialRoutes.js';
import recsRoutes from './routes/recommendationsRoutes.js';
import animeRoutes from './routes/animeRoutes.js';

const app = Fastify({ logger: true });

let initialized = false;

async function initialize() {
  if (initialized) return;

  await connectDB();

  await app.register(cors, {
    origin: true,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  await app.register(jwt, {
    secret: process.env.JWT_SECRET,
  });

  await app.register(multipart, {
    limits: {
      fileSize: 5 * 1024 * 1024,
    },
  });

  app.decorate('authenticate', async (request, reply) => {
    try {
      await request.jwtVerify();
    } catch {
      return reply.code(401).send({ error: 'Unauthorized' });
    }
  });

  app.get('/', async () => ({
    message: 'WGWAnime API is live',
  }));

  app.register(authRoutes, { prefix: '/api/auth' });
  app.register(watchlistRoutes, { prefix: '/api/watchlist' });
  app.register(reviewRoutes, { prefix: '/api/reviews' });
  app.register(socialRoutes, { prefix: '/api/social' });
  app.register(recsRoutes, { prefix: '/api/recommendations' });

  app.register(async (instance) => {
    await animeRoutes(instance);
  }, { prefix: '/api/anime' });

  app.register(async (instance) => {
    await animeRoutes(instance);
  }, { prefix: '/api' });

  await app.ready();

  initialized = true;
}

export default async function handler(req, res) {
  try {
    await initialize();
    app.server.emit('request', req, res);
  } catch (error) {
    app.log.error(error);

    if (!res.headersSent) {
      res.statusCode = 500;
      res.end(JSON.stringify({
        error: 'Internal Server Error',
      }));
    }
  }
}

if (!process.env.VERCEL) {
  try {
    await initialize();

    await app.listen({
      port: Number(process.env.PORT) || 3000,
      host: '0.0.0.0',
    });
  } catch (error) {
    app.log.error(error);
    process.exit(1);
  }
}
