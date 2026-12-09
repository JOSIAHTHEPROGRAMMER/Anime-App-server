
import { authenticate } from '../middlewares/authMiddleware.js';
import {
  getRecommendations,
  getSimilarTo,
  dismissRecommendation,
} from '../controllers/recommendationsController.js';

export default async function recommendationsRoutes(app) {
  const protectedRoute = { preHandler: authenticate };

  app.get('/', protectedRoute, getRecommendations);
  app.get('/similar/:providerId', protectedRoute, getSimilarTo);
  app.delete('/:providerId', protectedRoute, dismissRecommendation);
}
