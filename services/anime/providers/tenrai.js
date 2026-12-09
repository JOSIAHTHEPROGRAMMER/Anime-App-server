const BASE_URL = (
    process.env.ANIME_API_BASE ?? 'https://tenrai.org/api/v1'
).replace(/\/+$/, '');

const SERVER_KEY = process.env.ANIME_API_SERVER_KEY || null;

// Public limit is 120 requests/minute and 4/second, counted per IP.
// 600ms spacing is about 100/minute. A Server Key allows 300/minute.
const MIN_INTERVAL_MS =
    Number(process.env.ANIME_API_MIN_INTERVAL_MS) || (SERVER_KEY ? 250 : 600);

const MAX_QUEUE_DELAY_MS = 10000;
const REQUEST_TIMEOUT = 10000;

let nextSlot = 0;

/**
 * Reserves the next upstream request slot so bursts never exceed the
 * provider's rate limit. Fails fast if the queue is too long.
 */
async function waitForSlot() {
    const now = Date.now();
    const start = Math.max(now, nextSlot);

    if (start - now > MAX_QUEUE_DELAY_MS) {
        throw createError('Anime data is temporarily unavailable', 503);
    }

    nextSlot = start + MIN_INTERVAL_MS;

    if (start > now) {
        await new Promise((resolve) => setTimeout(resolve, start - now));
    }
}

function createError(message, status) {
    const error = new Error(message);

    error.status = status;

    return error;
}

function statusFromUpstream(upstreamStatus) {
    if (upstreamStatus === 404) {
        return 404;
    }

    if (
        upstreamStatus === 403 ||
        upstreamStatus === 429 ||
        upstreamStatus === 503
    ) {
        return 503;
    }

    return 502;
}

const PUBLIC_MESSAGES = Object.freeze({
    404: 'Resource not found',
    503: 'Anime data is temporarily unavailable',
    502: 'Anime data request failed',
    504: 'Anime data request timed out',
});

async function request(path, params = {}) {
    await waitForSlot();

    const url = new URL(`${BASE_URL}${path}`);

    for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null && value !== '') {
            url.searchParams.set(key, String(value));
        }
    }

    const headers = { Accept: 'application/json' };

    if (SERVER_KEY) {
        headers['X-Server-Key'] = SERVER_KEY;
    }

    const controller = new AbortController();
    const timeout = setTimeout(
        () => controller.abort(),
        REQUEST_TIMEOUT,
    );

    try {
        const response = await fetch(url, {
            signal: controller.signal,
            headers,
        });

        if (!response.ok) {
            const status = statusFromUpstream(response.status);

            // Provider details stay in the server log, not in API responses.
            console.error(
                `[anime provider] ${response.status} for ${path}`,
            );

            throw createError(PUBLIC_MESSAGES[status], status);
        }

        return await response.json();
    } catch (error) {
        if (error.status) {
            throw error;
        }

        if (error.name === 'AbortError') {
            throw createError(PUBLIC_MESSAGES[504], 504);
        }

        console.error(`[anime provider] request failed for ${path}`, error);

        throw createError(PUBLIC_MESSAGES[502], 502);
    } finally {
        clearTimeout(timeout);
    }
}

const capabilities = Object.freeze({
    seasonNow: true,
    seasonUpcoming: true,
    seasonPast: true,
    animeById: true,
    search: true,
    genres: true,
    top: true,
    recommendations: true,
    random: true,
    characters: true,
    animeStaff: true,
    animeReviews: true,
    animeRelations: true,
    characterSearch: true,
    characterById: true,
    peopleSearch: true,
    personById: true,
    producerSearch: true,
    producerById: true,
});

const TenraiProvider = {
    id: 'tenrai',
    name: 'Tenrai',
    capabilities,

    seasonNow(page = 1) {
        return request('/seasons/now', { page });
    },

    seasonUpcoming(page = 1) {
        return request('/seasons/upcoming', { page });
    },

    seasonPast(year, season, page = 1) {
        return request(
            `/seasons/${encodeURIComponent(year)}/${encodeURIComponent(season)}`,
            { page },
        );
    },

    animeById(id) {
        return request(`/anime/${encodeURIComponent(id)}/full`);
    },

    search(params = {}) {
        return request('/anime', params);
    },

    genres() {
        return request('/genres/anime');
    },

    top(filter = '', page = 1) {
        return request('/top/anime', { filter, page });
    },

    recommendations(id) {
        return request(
            `/anime/${encodeURIComponent(id)}/recommendations`,
        );
    },

    random() {
        return request('/random/anime');
    },

    characters(id) {
        return request(`/anime/${encodeURIComponent(id)}/characters`);
    },

    animeStaff(id) {
        return request(`/anime/${encodeURIComponent(id)}/staff`);
    },

    animeReviews(id, page = 1) {
        return request(`/anime/${encodeURIComponent(id)}/reviews`, { page });
    },

    animeRelations(id) {
        return request(`/anime/${encodeURIComponent(id)}/relations`);
    },

    characterSearch(params = {}) {
        return request('/characters', params);
    },

    characterById(id) {
        return request(`/characters/${encodeURIComponent(id)}/full`);
    },

    peopleSearch(params = {}) {
        return request('/people', params);
    },

    personById(id) {
        return request(`/people/${encodeURIComponent(id)}/full`);
    },

    producerSearch(params = {}) {
        return request('/producers', params);
    },

    producerById(id) {
        return request(`/producers/${encodeURIComponent(id)}/full`);
    },
};

export default TenraiProvider;