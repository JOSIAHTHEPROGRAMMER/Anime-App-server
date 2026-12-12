
import test from 'node:test';
import assert from 'node:assert/strict';

import { AnimeService } from '../services/animeService.js';
import { registerProvider } from '../services/anime/providerRegistry.js';

const sampleAnime = {
    mal_id: 12345,
    title: 'Example Anime',
    title_english: 'Example Anime English',
    images: {
        jpg: {
            image_url: 'https://example.com/anime.jpg',
        },
    },
    episodes: 12,
    score: 8.5,
    genres: [{ mal_id: 1, name: 'Action' }],
};

const calls = {
    seasonNow: 0,
    seasonUpcoming: 0,
    seasonPast: 0,
    animeById: 0,
    search: 0,
    genres: 0,
    top: 0,
    recommendations: 0,
    random: 0,
    characters: 0,
};

const testProvider = {
    id: 'test-provider',
    name: 'Test Provider',

    capabilities: {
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
    },

    async seasonNow() {
        calls.seasonNow++;

        return {
            data: [sampleAnime],
            pagination: { current_page: 1 },
        };
    },

    async seasonUpcoming() {
        calls.seasonUpcoming++;

        return { data: [], pagination: null };
    },

    async seasonPast() {
        calls.seasonPast++;

        return { data: [], pagination: null };
    },

    async animeById() {
        calls.animeById++;

        return { data: sampleAnime };
    },

    async search() {
        calls.search++;

        return { data: [sampleAnime], pagination: null };
    },

    async genres() {
        calls.genres++;

        return { data: [{ mal_id: 1, name: 'Action' }] };
    },

    async top() {
        calls.top++;

        return { data: [sampleAnime], pagination: null };
    },

    async recommendations() {
        calls.recommendations++;

        return {
            data: [{
                entry: sampleAnime,
                votes: 10,
            }],
        };
    },

    async random() {
        calls.random++;

        return { data: sampleAnime };
    },

    async characters() {
        calls.characters++;

        return {
            data: [{
                character: {
                    mal_id: 77,
                    name: 'Example Character',
                    images: { jpg: { image_url: 'https://example.com/char.jpg' } },
                },
                role: 'Main',
                favorites: 5,
                voice_actors: [],
            }],
        };
    },
};

registerProvider(testProvider);
process.env.ANIME_PROVIDER = testProvider.id;

test('anime service normalizes responses from the active provider', async () => {
    const season = await AnimeService.seasonNow(1);

    assert.equal(season.data.length, 1);
    assert.equal(season.data[0].id, 'test-provider:12345');
    assert.equal(season.data[0].provider, 'test-provider');
    assert.equal(season.data[0].titles.default, 'Example Anime');
    assert.deepEqual(season.pagination, { current_page: 1 });

    const anime = await AnimeService.animeById(12345);

    assert.equal(anime.data.id, 'test-provider:12345');

    const search = await AnimeService.search({ q: 'Example' });

    assert.equal(search.data[0].id, 'test-provider:12345');

    const top = await AnimeService.top();

    assert.equal(top.data[0].id, 'test-provider:12345');

    const recommendations = await AnimeService.recommendations(12345);

    assert.equal(
        recommendations.data[0].entry.id,
        'test-provider:12345',
    );

    assert.equal(recommendations.data[0].votes, 10);

    const random = await AnimeService.random();

    assert.equal(random.data.id, 'test-provider:12345');
});


test('anime service forwards season and genre operations', async () => {
    const initialUpcomingCalls = calls.seasonUpcoming;
    const initialPastCalls = calls.seasonPast;
    const initialSearchCalls = calls.search;

    const upcoming = await AnimeService.seasonUpcoming(2);
    const past = await AnimeService.seasonPast(2024, 'winter', 1);
    const genre = await AnimeService.byGenre(1, 2);

    assert.deepEqual(upcoming.data, []);
    assert.deepEqual(past.data, []);
    assert.equal(genre.data[0].id, 'test-provider:12345');

    assert.equal(calls.seasonUpcoming - initialUpcomingCalls, 1);
    assert.equal(calls.seasonPast - initialPastCalls, 1);
    assert.equal(calls.search - initialSearchCalls, 1);
});


test('anime service returns genres and characters without anime normalization', async () => {
    const genres = await AnimeService.genres();
    const characters = await AnimeService.characters(12345);

    assert.equal(genres.data[0].name, 'Action');
    assert.equal(characters.data[0].name, 'Example Character');
    assert.equal(characters.data[0].externalIds.malId, 77);
});

test('anime service caches repeated season requests', async () => {
    const initialCalls = calls.seasonNow;

    await AnimeService.seasonNow(99);
    await AnimeService.seasonNow(99);

    assert.equal(calls.seasonNow - initialCalls, 1);
});

test('anime service caches individual anime requests', async () => {
    const initialCalls = calls.animeById;

    await AnimeService.animeById(98765);
    await AnimeService.animeById(98765);

    assert.equal(calls.animeById - initialCalls, 1);
});

test('anime service shares concurrent requests for the same resource', async () => {
    const initialCalls = calls.seasonNow;

    const [first, second] = await Promise.all([
        AnimeService.seasonNow(100),
        AnimeService.seasonNow(100),
    ]);

    assert.equal(calls.seasonNow - initialCalls, 1);
    assert.deepEqual(first, second);
});
