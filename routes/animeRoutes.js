
import {
    getSeasonNow,
    getSeasonUpcoming,
    getSeasonPast,
    getAnimeById,
    searchAnime,
    getGenres,
    getTopAnime,
    getRecommendations,
    getRandomAnime,
    getCharacters,
} from '../controllers/animeController.js';

export default async function animeRoutes(app) {
    app.get('/seasons/now', getSeasonNow);
    app.get('/seasons/upcoming', getSeasonUpcoming);
    app.get('/seasons/:year/:season', getSeasonPast);

    app.get('/anime', searchAnime);
    app.get('/anime/:malId/full', getAnimeById);
    app.get('/anime/:malId/recommendations', getRecommendations);
    app.get('/anime/:malId/characters', getCharacters);
    app.get('/anime/:malId', getAnimeById);

    app.get('/genres/anime', getGenres);
    app.get('/top/anime', getTopAnime);
    app.get('/random/anime', getRandomAnime);
}
