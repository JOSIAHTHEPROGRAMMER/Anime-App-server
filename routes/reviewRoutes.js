import { authenticate } from '../middlewares/authMiddleware.js';

import {
  getReviewsForAnime,
  getReviewsByUser,
  getMyReview,
  upsertReview,
  removeReview,
  toggleLike,
} from '../controllers/reviewController.js';

export default async function reviewRoutes(app) {
  const protectedRoute = { preHandler: authenticate };

  // Public review retrieval.
  app.get('/anime/:provider/:providerId', getReviewsForAnime);
  app.get('/anime/:malId', getReviewsForAnime);
  app.get('/user/:username', getReviewsByUser);

  // Authenticated review management.
  app.get('/anime/:provider/:providerId/mine', protectedRoute, getMyReview);
  app.get('/anime/:malId/mine', protectedRoute, getMyReview);

  app.post('/', protectedRoute, upsertReview);

  app.delete('/anime/:provider/:providerId', protectedRoute, removeReview);
  app.delete('/anime/:malId', protectedRoute, removeReview);

  app.post('/:reviewId/like', protectedRoute, toggleLike);
}