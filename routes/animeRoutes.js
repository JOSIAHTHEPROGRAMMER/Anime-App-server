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
    getAnimeStaff,
    getAnimeRelations,
    searchCharacters,
    getCharacterById,
    searchPeople,
    getPersonById,
    searchProducers,
    getProducerById,

} from '../controllers/animeController.js';

export default async function animeRoutes(app) {
    // Seasons.
    app.get('/seasons/now', getSeasonNow);
    app.get('/seasons/upcoming', getSeasonUpcoming);
    app.get('/seasons/:year/:season', getSeasonPast);

    // Anime.
    app.get('/anime', searchAnime);
    app.get('/anime/:malId/full', getAnimeById);
    app.get('/anime/:malId/recommendations', getRecommendations);
    app.get('/anime/:malId/characters', getCharacters);
    app.get('/anime/:malId/staff', getAnimeStaff);
    app.get('/anime/:malId/relations', getAnimeRelations);
    app.get('/anime/:malId', getAnimeById);

    // Characters.
    app.get('/characters', searchCharacters);
    app.get('/characters/:id', getCharacterById);

    // People (voice actors, directors, composers, and other staff).
    app.get('/people', searchPeople);
    app.get('/people/:id', getPersonById);

    // Producers and studios (one entity type upstream).
    app.get('/producers', searchProducers);
    app.get('/producers/:id', getProducerById);

    // Discovery.
    app.get('/genres/anime', getGenres);
    app.get('/top/anime', getTopAnime);
    app.get('/random/anime', getRandomAnime);
}