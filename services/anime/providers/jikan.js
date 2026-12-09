
const BASE_URL = 'https://api.jikan.moe/v4';

const REQUEST_TIMEOUT = 10000;
const REQUEST_INTERVAL = 350;

let requestQueue = Promise.resolve();
let lastRequestAt = 0;

function scheduleRequest() {
    const scheduled = requestQueue.then(async () => {
        const elapsed = Date.now() - lastRequestAt;
        const delay = Math.max(0, REQUEST_INTERVAL - elapsed);

        if (delay > 0) {
            await new Promise((resolve) => setTimeout(resolve, delay));
        }

        lastRequestAt = Date.now();
    });

    requestQueue = scheduled.catch(() => { });

    return scheduled;
}

async function request(path, params = {}) {
    const url = new URL(`${BASE_URL}${path}`);

    for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null && value !== '') {
            url.searchParams.set(key, String(value));
        }
    }

    await scheduleRequest();

    const controller = new AbortController();
    const timeout = setTimeout(
        () => controller.abort(),
        REQUEST_TIMEOUT,
    );

    try {
        const response = await fetch(url, {
            signal: controller.signal,
            headers: {
                Accept: 'application/json',
            },
        });

        if (!response.ok) {
            const error = new Error(
                `Jikan returned HTTP ${response.status}`,
            );

            error.status = response.status === 429 ? 503 : 502;

            throw error;
        }

        return await response.json();
    } catch (error) {
        if (error.name === 'AbortError') {
            const timeoutError = new Error(
                'Jikan request timed out',
            );

            timeoutError.status = 504;

            throw timeoutError;
        }

        throw error;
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
    animeStaff: false,
    animeReviews: false,
    animeRelations: false,
    characterSearch: false,
    characterById: false,
    peopleSearch: false,
    personById: false,
    producerSearch: false,
    producerById: false,
});

const JikanProvider = {
    id: 'jikan',
    name: 'Jikan',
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
};

export default JikanProvider;
