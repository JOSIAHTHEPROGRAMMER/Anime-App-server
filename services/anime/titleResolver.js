import { AnimeService } from '../animeService.js';

const MAX_QUERY_LENGTH = 100;
const SEARCH_LIMIT = 5;

/**
 * Lowercases, strips accents and punctuation, and collapses spacing, so
 * "Fullmetal Alchemist: Brotherhood" and "fullmetal alchemist brotherhood"
 * compare equal. Titles in non-Latin scripts normalize to an empty string.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeTitle(value) {
    return String(value ?? '')
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

/**
 * @param {import('./animeNormalizer.js').normalizeAnime extends never ? never : any} anime
 * @returns {string[]}
 */
function candidateTitles(anime) {
    return [anime.titles?.default, anime.titles?.english]
        .map(normalizeTitle)
        .filter(Boolean);
}

/**
 * Finds the anime a title refers to, or null if none can be trusted.
 *
 * A search result is accepted only if one of its titles equals the requested
 * title, or begins with it followed by more words ("Demon Slayer" matching
 * "Demon Slayer: Kimetsu no Yaiba"). Anything looser is rejected, because a
 * wrong match is worse than no match. Costs one provider search, which the
 * service caches.
 *
 * @param {unknown} title
 * @returns {Promise<any | null>}
 */
export async function resolveTitle(title) {
    if (typeof title !== 'string') {
        return null;
    }

    const query = title.trim().slice(0, MAX_QUERY_LENGTH);
    const target = normalizeTitle(query);

    if (!target) {
        return null;
    }

    const { data } = await AnimeService.search({ q: query, limit: SEARCH_LIMIT });

    const results = (data ?? []).filter(
        (anime) => anime.externalIds?.malId !== null && anime.externalIds?.malId !== undefined,
    );

    const exact = results.find((anime) => candidateTitles(anime).includes(target));

    if (exact) {
        return exact;
    }

    // The provider's relevance order puts the closest match first, so take
    // the first result that merely extends the requested title.
    return results.find((anime) =>
        candidateTitles(anime).some((candidate) => candidate.startsWith(`${target} `)),
    ) ?? null;
}

/**
 * Resolves several titles at once. Titles that can't be matched, and lookups
 * that fail, are dropped without failing the rest. Provider requests are
 * throttled upstream, so a large batch simply takes longer.
 *
 * @param {unknown[]} titles
 * @returns {Promise<Array<any | null>>} One entry per title, in order.
 */
export async function resolveTitles(titles) {
    const settled = await Promise.allSettled(titles.map((title) => resolveTitle(title)));

    return settled.map((result) => (result.status === 'fulfilled' ? result.value : null));
}