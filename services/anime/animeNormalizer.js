const YOUTUBE_ID = /^[\w-]{11}$/;

/**
 * Genres, themes, demographics, studios and producers all arrive as
 * { mal_id, name, type, url }. Entries with no id can't be linked to, so
 * they are dropped.
 *
 * @param {unknown} list
 * @returns {Array<{ externalIds: { malId: number }, name: string }>}
 */
function normalizeNamedList(list) {
    if (!Array.isArray(list)) {
        return [];
    }

    const result = [];

    for (const entry of list) {
        if (
            entry
            && typeof entry === 'object'
            && entry.mal_id !== null
            && entry.mal_id !== undefined
        ) {
            result.push({
                externalIds: { malId: entry.mal_id },
                name: typeof entry.name === 'string' ? entry.name : '',
            });
        }
    }

    return result;
}

/**
 * Reduces a trailer to what the app needs. `playable` is true only for a
 * public, embeddable video with no region restriction, so it can safely be
 * shown in an iframe.
 *
 * @param {any} trailer
 * @returns {{ youtubeId: string, playable: boolean } | null}
 */
function normalizeTrailer(trailer) {
    const id = trailer?.youtube_id;

    if (typeof id !== 'string' || !YOUTUBE_ID.test(id)) {
        return null;
    }

    const isPublic = !trailer.privacy_status || trailer.privacy_status === 'public';

    return {
        youtubeId: id,
        playable: trailer.embeddable !== false && isPublic && !trailer.region_restriction,
    };
}

/**
 * @param {any} aired
 * @returns {{ from: string | null, to: string | null, label: string | null } | null}
 */
function normalizeAired(aired) {
    if (!aired || typeof aired !== 'object') {
        return null;
    }

    return {
        from: aired.from ?? null,
        to: aired.to ?? null,
        label: aired.string ?? null,
    };
}

/**
 * Extracts an anime record from a provider response.
 *
 * @param {object} anime
 * @param {string} provider
 */
export function normalizeAnime(anime, provider) {
    if (!anime || typeof anime !== 'object') {
        throw new TypeError('Invalid anime record');
    }

    const malId = anime.mal_id ?? null;
    const providerId = anime.provider_id ?? malId;

    if (providerId === null || providerId === undefined) {
        throw new TypeError('Anime record is missing its provider ID');
    }

    const images = anime.images ?? {};

    return {
        id: `${provider}:${providerId}`,
        provider,
        providerId: String(providerId),
        externalIds: {
            malId,
        },
        titles: {
            default: anime.title ?? '',
            english: anime.title_english ?? null,
            japanese: anime.title_japanese ?? null,
        },
        synopsis: anime.synopsis ?? '',
        images: {
            image: images.webp?.image_url
                ?? images.jpg?.image_url
                ?? null,
            small: images.webp?.small_image_url
                ?? images.jpg?.small_image_url
                ?? null,
            large: images.webp?.large_image_url
                ?? images.jpg?.large_image_url
                ?? null,
        },
        type: anime.type ?? null,
        status: anime.status ?? null,
        episodes: anime.episodes ?? null,
        duration: anime.duration ?? null,
        score: anime.score ?? null,
        scoredBy: anime.scored_by ?? null,
        rank: anime.rank ?? null,
        popularity: anime.popularity ?? null,
        members: anime.members ?? null,
        favorites: anime.favorites ?? null,
        season: anime.season ?? null,
        year: anime.year ?? null,
        airing: anime.airing ?? false,
        aired: normalizeAired(anime.aired),
        rating: anime.rating ?? null,
        genres: normalizeNamedList(anime.genres),
        themes: normalizeNamedList(anime.themes),
        demographics: normalizeNamedList(anime.demographics),
        studios: normalizeNamedList(anime.studios),
        producers: normalizeNamedList(anime.producers),
        source: anime.source ?? null,
        trailer: normalizeTrailer(anime.trailer),
        url: anime.url ?? null,
    };
}

/**
 * Normalizes a collection of anime records.
 *
 * @param {Array<object>} animeList
 * @param {string} provider
 */
export function normalizeAnimeList(animeList, provider) {
    if (!Array.isArray(animeList)) {
        return [];
    }

    return animeList.map((anime) => normalizeAnime(anime, provider));
}

/**
 * Normalizes a standard paginated anime response.
 *
 * @param {object} response
 * @param {string} provider
 */
export function normalizeAnimeResponse(response, provider) {
    const data = response?.data ?? [];

    return {
        data: normalizeAnimeList(data, provider),
        pagination: response?.pagination ?? null,
    };
}

// ---------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------

/**
 * MAL serves a generic question-mark image when an entry has no picture.
 * Treating it as "no image" lets the UI show its own fallback.
 */
function cleanImageUrl(url) {
    if (typeof url !== 'string' || !url || url.includes('questionmark')) {
        return null;
    }

    return url;
}

function normalizeImages(images) {
    return {
        image: cleanImageUrl(
            images?.webp?.image_url ?? images?.jpg?.image_url,
        ),
        small: cleanImageUrl(
            images?.webp?.small_image_url ?? images?.jpg?.small_image_url,
        ),
    };
}

/**
 * Maps a list, skipping entries that cannot be normalized so one
 * malformed record never fails a whole page.
 */
function mapValid(list, mapper) {
    if (!Array.isArray(list)) {
        return [];
    }

    const results = [];

    for (const item of list) {
        try {
            const mapped = mapper(item);

            if (mapped) {
                results.push(mapped);
            }
        } catch {
            // Skip malformed entries.
        }
    }

    return results;
}

function hasId(record) {
    return record?.mal_id !== null && record?.mal_id !== undefined;
}

function normalizeMangaRef(manga) {
    if (!hasId(manga)) {
        return null;
    }

    return {
        externalIds: { malId: manga.mal_id },
        titles: { default: manga.title ?? '' },
        images: normalizeImages(manga.images),
        url: manga.url ?? null,
    };
}

// ---------------------------------------------------------------------
// People
// ---------------------------------------------------------------------

function normalizePersonRef(person) {
    if (!hasId(person)) {
        return null;
    }

    return {
        externalIds: { malId: person.mal_id },
        name: person.name ?? '',
        images: normalizeImages(person.images),
        url: person.url ?? null,
    };
}

function normalizePerson(person) {
    const ref = normalizePersonRef(person);

    if (!ref) {
        return null;
    }

    return {
        ...ref,
        givenName: person.given_name ?? null,
        familyName: person.family_name ?? null,
        alternateNames: Array.isArray(person.alternate_names)
            ? person.alternate_names
            : [],
        birthday: person.birthday ?? null,
        favorites: person.favorites ?? null,
        about: person.about ?? '',
        websiteUrl: person.website_url ?? null,
    };
}

function normalizeCharacterRef(character) {
    if (!hasId(character)) {
        return null;
    }

    return {
        externalIds: { malId: character.mal_id },
        name: character.name ?? '',
        images: normalizeImages(character.images),
        url: character.url ?? null,
    };
}

/**
 * Normalizes a paginated people search.
 *
 * @param {object} response
 */
export function normalizePeopleResponse(response) {
    return {
        data: mapValid(response?.data, (person) => {
            const profile = normalizePerson(person);

            if (!profile) {
                return null;
            }

            // Directory cards don't need full biographies.
            const { about: _about, ...summary } = profile;

            return summary;
        }),
        pagination: response?.pagination ?? null,
    };
}

/**
 * Normalizes a full person profile with staff and voice credits.
 *
 * @param {object} response
 * @param {string} provider
 */
export function normalizePersonResponse(response, provider) {
    const person = normalizePerson(response?.data);

    if (!person) {
        throw new TypeError('Person record is missing its ID');
    }

    const data = response.data;

    return {
        data: {
            ...person,
            staffCredits: mapValid(data.anime, (credit) => ({
                position: credit.position ?? null,
                anime: normalizeAnime(credit.anime, provider),
            })),
            mangaCredits: mapValid(data.manga, (credit) => {
                const manga = normalizeMangaRef(credit.manga);

                return manga
                    ? { position: credit.position ?? null, manga }
                    : null;
            }),
            voiceRoles: mapValid(data.voices, (role) => {
                const character = normalizeCharacterRef(role.character);

                return character
                    ? {
                        role: role.role ?? null,
                        anime: normalizeAnime(role.anime, provider),
                        character,
                    }
                    : null;
            }),
        },
    };
}

// ---------------------------------------------------------------------
// Characters
// ---------------------------------------------------------------------

function normalizeVoiceActor(entry) {
    const person = normalizePersonRef(entry?.person);

    if (!person) {
        return null;
    }

    return {
        person,
        language: entry.language ?? null,
    };
}

/**
 * Normalizes one anime-character entry (the anime's cast list).
 * Returns null when the entry has no usable character identity.
 *
 * @param {object} entry
 */
export function normalizeCharacterEntry(entry) {
    const character = normalizeCharacterRef(entry?.character);

    if (!character) {
        return null;
    }

    return {
        ...character,
        role: entry.role ?? null,
        favorites: entry.favorites ?? null,
        voiceActors: mapValid(entry.voice_actors, normalizeVoiceActor),
    };
}

/**
 * Normalizes an anime's character list.
 *
 * @param {object} response
 */
export function normalizeCharactersResponse(response) {
    return {
        data: mapValid(response?.data, normalizeCharacterEntry),
    };
}

function normalizeCharacterProfile(character) {
    const ref = normalizeCharacterRef(character);

    if (!ref) {
        return null;
    }

    return {
        ...ref,
        nameKanji: character.name_kanji ?? null,
        nicknames: Array.isArray(character.nicknames)
            ? character.nicknames
            : [],
        favorites: character.favorites ?? null,
        about: character.about ?? '',
    };
}

/**
 * Normalizes a paginated character search.
 *
 * @param {object} response
 */
export function normalizeCharacterSearchResponse(response) {
    return {
        data: mapValid(response?.data, (character) => {
            const profile = normalizeCharacterProfile(character);

            if (!profile) {
                return null;
            }

            // Biographies can run to 10 KB or more per character.
            const { about: _about, ...summary } = profile;

            return summary;
        }),
        pagination: response?.pagination ?? null,
    };
}
/**
 * Normalizes a full character profile with appearances and voice actors.
 *
 * @param {object} response
 * @param {string} provider
 */
export function normalizeCharacterProfileResponse(response, provider) {
    const profile = normalizeCharacterProfile(response?.data);

    if (!profile) {
        throw new TypeError('Character record is missing its ID');
    }

    const data = response.data;

    return {
        data: {
            ...profile,
            animeAppearances: mapValid(data.anime, (appearance) => ({
                role: appearance.role ?? null,
                anime: normalizeAnime(appearance.anime, provider),
            })),
            mangaAppearances: mapValid(data.manga, (appearance) => {
                const manga = normalizeMangaRef(appearance.manga);

                return manga
                    ? { role: appearance.role ?? null, manga }
                    : null;
            }),
            voiceActors: mapValid(data.voices, normalizeVoiceActor),
        },
    };
}

// ---------------------------------------------------------------------
// Producers and studios (one entity type upstream)
// ---------------------------------------------------------------------

function normalizeProducer(producer) {
    if (!hasId(producer)) {
        return null;
    }

    const titles = Array.isArray(producer.titles) ? producer.titles : [];
    const defaultTitle =
        titles.find((entry) => entry.type === 'Default')?.title
        ?? titles[0]?.title
        ?? '';

    return {
        externalIds: { malId: producer.mal_id },
        name: defaultTitle,
        japaneseName:
            titles.find((entry) => entry.type === 'Japanese')?.title ?? null,
        alternateNames: titles
            .filter((entry) => entry.type === 'Synonym')
            .map((entry) => entry.title),
        images: {
            image: cleanImageUrl(
                producer.images?.webp?.image_url
                ?? producer.images?.jpg?.image_url,
            ),
            small: null,
        },
        favorites: producer.favorites ?? null,
        established: producer.established ?? null,
        about: producer.about ?? '',
        animeCount: producer.count ?? null,
        url: producer.url ?? null,
    };
}

/**
 * Normalizes a paginated producer search.
 *
 * @param {object} response
 */
export function normalizeProducersResponse(response) {
    return {
        data: mapValid(response?.data, (producer) => {
            const normalized = normalizeProducer(producer);

            if (!normalized) {
                return null;
            }

            // Directory cards don't need full company biographies.
            const { about: _about, ...summary } = normalized;

            return summary;
        }),
        pagination: response?.pagination ?? null,
    };
}

/**
 * Normalizes a single producer profile.
 *
 * @param {object} response
 */
export function normalizeProducerResponse(response) {
    const producer = normalizeProducer(response?.data);

    if (!producer) {
        throw new TypeError('Producer record is missing its ID');
    }

    return { data: producer };
}

// ---------------------------------------------------------------------
// Anime staff
// ---------------------------------------------------------------------

/**
 * Normalizes an anime's staff list.
 *
 * @param {object} response
 */
export function normalizeStaffResponse(response) {
    return {
        data: mapValid(response?.data, (entry) => {
            const person = normalizePersonRef(entry?.person);

            return person
                ? {
                    person,
                    positions: Array.isArray(entry.positions)
                        ? entry.positions
                        : [],
                }
                : null;
        }),
    };
}


// ---------------------------------------------------------------------
// Related anime (sequels, prequels, side stories, adaptations)
// ---------------------------------------------------------------------

/**
 * Normalizes an anime's relations. Entries are grouped by relation type, in
 * the provider's order, and each entry can be an anime or a manga (a source
 * adaptation, for example). Groups with no usable entries are dropped.
 *
 * @param {object} response
 */
export function normalizeRelationsResponse(response) {
    return {
        data: mapValid(response?.data, (group) => {
            if (typeof group?.relation !== 'string' || !group.relation.trim()) {
                return null;
            }

            const entries = mapValid(group.entry, (entry) => {
                if (!hasId(entry)) {
                    return null;
                }

                return {
                    type: String(entry.type ?? '').toLowerCase() === 'manga'
                        ? 'manga'
                        : 'anime',
                    externalIds: { malId: entry.mal_id },
                    name: entry.name ?? '',
                    url: entry.url ?? null,
                };
            });

            return entries.length > 0
                ? { relation: group.relation.trim(), entries }
                : null;
        }),
    };
}

// ---------------------------------------------------------------------
// Genres
// ---------------------------------------------------------------------

/**
 * Normalizes the genre list used by the browse filters. Entries with no id
 * can't be filtered on, so they are dropped.
 *
 * @param {object} response
 */
export function normalizeGenresResponse(response) {
    return {
        data: mapValid(response?.data, (genre) => {
            if (!hasId(genre)) {
                return null;
            }

            return {
                externalIds: { malId: genre.mal_id },
                name: typeof genre.name === 'string' ? genre.name : '',
                count: typeof genre.count === 'number' ? genre.count : null,
            };
        }),
    };
}