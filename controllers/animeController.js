import { AnimeService } from '../services/animeService.js';

const PUBLIC_MESSAGES = Object.freeze({
    400: 'Invalid request',
    404: 'Resource not found',
    501: 'This feature is not available',
    502: 'Anime data request failed',
    503: 'Anime data is temporarily unavailable',
    504: 'Anime data request timed out',
});

const SEASONS = new Set(['winter', 'spring', 'summer', 'fall']);
const MAX_PAGE = 20000;
const MAX_PARAM_LENGTH = 100;

// Directory endpoints only forward parameters we have verified or
// expect the provider schema to support.
const PEOPLE_PARAMS = [
    'q',
    'letter',
    'page',
    'limit',
    'order_by',
    'sort',
    'voice_language',
    'credit',
    'min_favorites',
    'sfw',
];

const CHARACTER_PARAMS = [
    'q',
    'letter',
    'page',
    'limit',
    'order_by',
    'sort',
    'min_favorites',
    'sfw',
];

const PRODUCER_PARAMS = ['q', 'letter', 'page', 'limit', 'order_by', 'sort'];

class RequestError extends Error {
    constructor(message = 'Invalid request', status = 400) {
        super(message);
        this.status = status;
    }
}

function handleError(error, request, reply) {
    const status = PUBLIC_MESSAGES[error.status] ? error.status : 502;

    // The real cause stays in the server log, not in the response.
    request.log.error(error);

    return reply.code(status).send({ error: PUBLIC_MESSAGES[status] });
}

function route(handler) {
    return async (request, reply) => {
        try {
            return await handler(request, reply);
        } catch (error) {
            return handleError(error, request, reply);
        }
    };
}

function parsePage(value) {
    if (value === undefined || value === '') {
        return 1;
    }

    const page = Number(value);

    if (!Number.isInteger(page) || page < 1 || page > MAX_PAGE) {
        throw new RequestError();
    }

    return page;
}

function parseId(value) {
    const text = String(value ?? '');

    if (!/^\d{1,9}$/.test(text) || Number(text) < 1) {
        throw new RequestError();
    }

    return text;
}

export const getAnimeRelations = route((request) =>
    AnimeService.relations(getIdParam(request)),
);

function getIdParam(request) {
    return parseId(request.params.providerId ?? request.params.malId);
}

/**
 * Keeps only plain string parameters with safe names. Arrays and
 * nested objects (from repeated or bracketed query keys) are dropped.
 */
function cleanQuery(query = {}, allowed = null) {
    const clean = {};

    for (const [key, value] of Object.entries(query)) {
        if (allowed && !allowed.includes(key)) {
            continue;
        }

        if (!/^[a-z0-9_-]{1,40}$/i.test(key)) {
            continue;
        }

        if (typeof value !== 'string' || value.length > MAX_PARAM_LENGTH) {
            continue;
        }

        clean[key] = value;
    }

    if (clean.page !== undefined) {
        clean.page = parsePage(clean.page);
    }

    return clean;
}

export const getSeasonNow = route((request) =>
    AnimeService.seasonNow(parsePage(request.query.page)),
);

export const getSeasonUpcoming = route((request) =>
    AnimeService.seasonUpcoming(parsePage(request.query.page)),
);

export const getSeasonPast = route((request) => {
    const { year, season } = request.params;

    if (!/^\d{4}$/.test(String(year)) || !SEASONS.has(String(season))) {
        throw new RequestError();
    }

    return AnimeService.seasonPast(year, season, parsePage(request.query.page));
});

export const getAnimeById = route((request) =>
    AnimeService.animeById(getIdParam(request)),
);

export const searchAnime = route((request) =>
    AnimeService.search(cleanQuery(request.query)),
);

export const getGenres = route(() => AnimeService.genres());

export const getTopAnime = route((request) => {
    const filter = request.query.filter ?? '';

    if (typeof filter !== 'string' || !/^[a-z_]{0,30}$/.test(filter)) {
        throw new RequestError();
    }

    return AnimeService.top(filter, parsePage(request.query.page));
});

export const getRecommendations = route((request) =>
    AnimeService.recommendations(getIdParam(request)),
);

export const getRandomAnime = route(() => AnimeService.random());

export const getCharacters = route((request) =>
    AnimeService.characters(getIdParam(request)),
);

export const getAnimeStaff = route((request) =>
    AnimeService.staff(getIdParam(request)),
);

export const searchCharacters = route((request) =>
    AnimeService.characterSearch(cleanQuery(request.query, CHARACTER_PARAMS)),
);

export const getCharacterById = route((request) =>
    AnimeService.characterById(parseId(request.params.id)),
);

export const searchPeople = route((request) =>
    AnimeService.peopleSearch(cleanQuery(request.query, PEOPLE_PARAMS)),
);

export const getPersonById = route((request) =>
    AnimeService.personById(parseId(request.params.id)),
);

export const searchProducers = route((request) =>
    AnimeService.producerSearch(cleanQuery(request.query, PRODUCER_PARAMS)),
);

export const getProducerById = route((request) =>
    AnimeService.producerById(parseId(request.params.id)),
);