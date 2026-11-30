
import { AnimeService } from '../services/animeService.js';

function handleError(error, reply) {
    return reply.code(error.status ?? 502).send({
        error: error.message ?? 'Anime provider request failed',
    });
}

export async function getSeasonNow(request, reply) {
    try {
        return await AnimeService.seasonNow(request.query.page ?? 1);
    } catch (error) {
        return handleError(error, reply);
    }
}

export async function getSeasonUpcoming(request, reply) {
    try {
        return await AnimeService.seasonUpcoming(request.query.page ?? 1);
    } catch (error) {
        return handleError(error, reply);
    }
}

export async function getSeasonPast(request, reply) {
    try {
        const { year, season } = request.params;

        return await AnimeService.seasonPast(
            year,
            season,
            request.query.page ?? 1,
        );
    } catch (error) {
        return handleError(error, reply);
    }
}

export async function getAnimeById(request, reply) {
    try {
        return await AnimeService.animeById(request.params.malId);
    } catch (error) {
        return handleError(error, reply);
    }
}

export async function searchAnime(request, reply) {
    try {
        return await AnimeService.search(request.query);
    } catch (error) {
        return handleError(error, reply);
    }
}

export async function getGenres(request, reply) {
    try {
        return await AnimeService.genres();
    } catch (error) {
        return handleError(error, reply);
    }
}

export async function getTopAnime(request, reply) {
    try {
        return await AnimeService.top(
            request.query.filter ?? '',
            request.query.page ?? 1,
        );
    } catch (error) {
        return handleError(error, reply);
    }
}

export async function getRecommendations(request, reply) {
    try {
        return await AnimeService.recommendations(request.params.malId);
    } catch (error) {
        return handleError(error, reply);
    }
}

export async function getRandomAnime(request, reply) {
    try {
        return await AnimeService.random();
    } catch (error) {
        return handleError(error, reply);
    }
}

export async function getCharacters(request, reply) {
    try {
        return await AnimeService.characters(request.params.malId);
    } catch (error) {
        return handleError(error, reply);
    }
}
