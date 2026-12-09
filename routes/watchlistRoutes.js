
import { authenticate } from '../middlewares/authMiddleware.js';

import {
  getWatchlist,
  getEntry,
  upsertEntry,
  updateEntry,
  removeEntry,
} from '../controllers/watchlistController.js';

export default async function watchlistRoutes(app) {
  const options = { preHandler: authenticate };

  app.get('/', options, getWatchlist);
  app.post('/', options, upsertEntry);

  // Provider-neutral endpoints.
  app.get('/:provider/:providerId', options, getEntry);
  app.patch('/:provider/:providerId', options, updateEntry);
  app.delete('/:provider/:providerId', options, removeEntry);

  // Legacy MAL ID endpoints.
  app.get('/:malId', options, getEntry);
  app.patch('/:malId', options, updateEntry);
  app.delete('/:malId', options, removeEntry);
}
