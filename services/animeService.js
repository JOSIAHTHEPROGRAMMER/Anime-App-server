
const TENRAI_BASE = (
    process.env.ANIME_API_BASE ?? 'https://tenrai.org/api/v4'
).replace(/\/+$/, '');

const CACHE_TTL = 5 * 60 * 1000;
const REQUEST_TIMEOUT = 10000;

const cache = new Map();

function getCached(key) {
    const entry = cache.get(key);

    if (!entry) return null;

    if (Date.now() >= entry.expiresAt) {
        cache.delete(key);
        return null;
    }

    return entry.data;
}

function setCached(key, data) {
    cache.set(key, {
        data,
        expiresAt: Date.now() + CACHE_TTL,
    });
}

async function request(path, params = {}) {
    const url = new URL(`${TENRAI_BASE}${path}`);

    for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null && value !== '') {
            url.searchParams.set(key, String(value));
        }
    }

    const cacheKey = url.toString();
    const cached = getCached(cacheKey);

    if (cached !== null) return cached;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);

    try {
        const response = await fetch(url, {
            signal: controller.signal,
            headers: { Accept: 'application/json' },
        });

        if (!response.ok) {
            const error = new Error(`Anime provider returned HTTP ${response.status}`);
            error.status = response.status === 429 ? 503 : 502;
            throw error;
        }

        const data = await response.json();
        setCached(cacheKey, data);

        return data;
    } catch (error) {
        if (error.name === 'AbortError') {
            const timeoutError = new Error('Anime provider request timed out');
            timeoutError.status = 504;
            throw timeoutError;
        }

        throw error;
    } finally {
        clearTimeout(timeout);
    }
}

export const AnimeService = {
    seasonNow(page = 1) {
        return request('/seasons/now', { page });
    },

    seasonUpcoming(page = 1) {
        return request('/seasons/upcoming', { page });
    },

    seasonPast(year, season, page = 1) {
        return request(`/seasons/${year}/${season}`, { page });
    },

    animeById(id) {
        return request(`/anime/${id}/full`);
    },

    search(params = {}) {
        return request('/anime', params);
    },

    byGenre(genreId, page = 1) {
        return request('/anime', {
            genres: genreId,
            page,
            order_by: 'score',
            sort: 'desc',
        });
    },

    genres() {
        return request('/genres/anime');
    },

    top(filter = '', page = 1) {
        return request('/top/anime', { filter, page });
    },

    recommendations(id) {
        return request(`/anime/${id}/recommendations`);
    },

    random() {
        return request('/random/anime');
    },

    characters(id) {
        return request(`/anime/${id}/characters`);
    },
};
