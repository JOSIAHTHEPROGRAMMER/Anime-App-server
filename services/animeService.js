import { executeProviderOperation } from './anime/providerContract.js';
import { getDefaultProvider } from './anime/providerRegistry.js';
import { registerAnimeProviders } from './anime/registerProviders.js';
import {
    normalizeAnime,
    normalizeAnimeResponse,
    normalizeCharactersResponse,
    normalizeCharacterSearchResponse,
    normalizeCharacterProfileResponse,
    normalizePeopleResponse,
    normalizePersonResponse,
    normalizeProducersResponse,
    normalizeProducerResponse,
    normalizeRelationsResponse,
    normalizeStaffResponse,
    normalizeGenresResponse,
} from './anime/animeNormalizer.js';

const DEFAULT_TTL = 30 * 60 * 1000;
const SLOW_TTL = 6 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;

// Reference data that changes rarely.
const SLOW_OPERATIONS = new Set([
    'genres',
    'characters',
    'animeStaff',
    'animeRelations',
    'characterSearch',
    'characterById',
    'peopleSearch',
    'personById',
    'producerSearch',
    'producerById',
]);

// Must return a fresh result every time.
const UNCACHED_OPERATIONS = new Set(['random']);

const cache = new Map();
const pendingRequests = new Map();

function getActiveProvider() {
    registerAnimeProviders();
    return getDefaultProvider();
}

function getTtl(operation) {
    return SLOW_OPERATIONS.has(operation) ? SLOW_TTL : DEFAULT_TTL;
}

function getCacheKey(provider, operation, args) {
    return `${provider.id}:${operation}:${JSON.stringify(args)}`;
}

function getCached(key) {
    const entry = cache.get(key);

    if (!entry) {
        return { hit: false };
    }

    if (Date.now() >= entry.expiresAt) {
        cache.delete(key);
        return { hit: false };
    }

    return {
        hit: true,
        data: entry.data,
    };
}

function setCached(key, data, ttl) {
    if (cache.has(key)) {
        cache.delete(key);
    } else if (cache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = cache.keys().next().value;

        if (oldestKey !== undefined) {
            cache.delete(oldestKey);
        }
    }

    cache.set(key, {
        data,
        expiresAt: Date.now() + ttl,
    });
}

async function execute(provider, operation, ...args) {
    if (UNCACHED_OPERATIONS.has(operation)) {
        return executeProviderOperation(provider, operation, ...args);
    }

    const cacheKey = getCacheKey(provider, operation, args);
    const cached = getCached(cacheKey);

    if (cached.hit) {
        return cached.data;
    }

    const pending = pendingRequests.get(cacheKey);

    if (pending) {
        return pending;
    }

    const request = executeProviderOperation(
        provider,
        operation,
        ...args,
    )
        .then((data) => {
            setCached(cacheKey, data, getTtl(operation));
            return data;
        })
        .finally(() => {
            pendingRequests.delete(cacheKey);
        });

    pendingRequests.set(cacheKey, request);

    return request;
}

function normalizeSingleResponse(response, providerId) {
    if (response?.data && !Array.isArray(response.data)) {
        return {
            ...response,
            data: normalizeAnime(response.data, providerId),
        };
    }

    return normalizeAnime(response, providerId);
}

function normalizeRecommendations(response, providerId) {
    if (!Array.isArray(response?.data)) {
        return response;
    }

    return {
        ...response,
        data: response.data.map((recommendation) => ({
            ...recommendation,
            entry: recommendation.entry
                ? normalizeAnime(recommendation.entry, providerId)
                : null,
        })),
    };
}

export const AnimeService = {
    async seasonNow(page = 1) {
        const provider = getActiveProvider();
        const response = await execute(provider, 'seasonNow', page);

        return normalizeAnimeResponse(response, provider.id);
    },

    async seasonUpcoming(page = 1) {
        const provider = getActiveProvider();
        const response = await execute(provider, 'seasonUpcoming', page);

        return normalizeAnimeResponse(response, provider.id);
    },

    async seasonPast(year, season, page = 1) {
        const provider = getActiveProvider();
        const response = await execute(
            provider,
            'seasonPast',
            year,
            season,
            page,
        );

        return normalizeAnimeResponse(response, provider.id);
    },

    async animeById(id) {
        const provider = getActiveProvider();
        const response = await execute(provider, 'animeById', id);

        return normalizeSingleResponse(response, provider.id);
    },

    async search(params = {}) {
        const provider = getActiveProvider();
        const response = await execute(provider, 'search', params);

        return normalizeAnimeResponse(response, provider.id);
    },

    async byGenre(genreId, page = 1) {
        const provider = getActiveProvider();

        const response = await execute(provider, 'search', {
            genres: genreId,
            page,
            order_by: 'score',
            sort: 'desc',
        });

        return normalizeAnimeResponse(response, provider.id);
    },

    async genres() {
        const provider = getActiveProvider();
        const response = await execute(provider, 'genres');

        return normalizeGenresResponse(response);
    },

    async top(filter = '', page = 1) {
        const provider = getActiveProvider();
        const response = await execute(provider, 'top', filter, page);

        return normalizeAnimeResponse(response, provider.id);
    },

    async recommendations(id) {
        const provider = getActiveProvider();
        const response = await execute(provider, 'recommendations', id);

        return normalizeRecommendations(response, provider.id);
    },

    async random() {
        const provider = getActiveProvider();
        const response = await execute(provider, 'random');

        return normalizeSingleResponse(response, provider.id);
    },

    async characters(id) {
        const provider = getActiveProvider();
        const response = await execute(provider, 'characters', id);

        return normalizeCharactersResponse(response);
    },

    async staff(id) {
        const provider = getActiveProvider();
        const response = await execute(provider, 'animeStaff', id);

        return normalizeStaffResponse(response);
    },

    async relations(id) {
        const provider = getActiveProvider();
        const response = await execute(provider, 'animeRelations', id);

        return normalizeRelationsResponse(response);
    },

    async characterSearch(params = {}) {
        const provider = getActiveProvider();
        const response = await execute(provider, 'characterSearch', params);

        return normalizeCharacterSearchResponse(response);
    },

    async characterById(id) {
        const provider = getActiveProvider();
        const response = await execute(provider, 'characterById', id);

        return normalizeCharacterProfileResponse(response, provider.id);
    },

    async peopleSearch(params = {}) {
        const provider = getActiveProvider();
        const response = await execute(provider, 'peopleSearch', params);

        return normalizePeopleResponse(response);
    },

    async personById(id) {
        const provider = getActiveProvider();
        const response = await execute(provider, 'personById', id);

        return normalizePersonResponse(response, provider.id);
    },

    async producerSearch(params = {}) {
        const provider = getActiveProvider();
        const response = await execute(provider, 'producerSearch', params);

        return normalizeProducersResponse(response);
    },

    async producerById(id) {
        const provider = getActiveProvider();
        const response = await execute(provider, 'producerById', id);

        return normalizeProducerResponse(response);
    },
};