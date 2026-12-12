
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    normalizeAnime,
    normalizeAnimeList,
    normalizeAnimeResponse,
} from '../services/anime/animeNormalizer.js';

const sampleAnime = {
    mal_id: 12345,
    title: 'Example Anime',
    title_english: 'Example Anime English',
    title_japanese: '例のアニメ',
    synopsis: 'An example synopsis.',
    images: {
        webp: {
            image_url: 'https://example.com/image.webp',
            small_image_url: 'https://example.com/small.webp',
            large_image_url: 'https://example.com/large.webp',
        },
    },
    type: 'TV',
    status: 'Finished Airing',
    episodes: 12,
    score: 8.5,
    scored_by: 10000,
    genres: [{ mal_id: 1, name: 'Action' }],
    studios: [{ mal_id: 1, name: 'Example Studio' }],
};

test('normalizes an anime record', () => {
    const result = normalizeAnime(sampleAnime, 'tenrai');

    assert.equal(result.id, 'tenrai:12345');
    assert.equal(result.provider, 'tenrai');
    assert.equal(result.providerId, '12345');
    assert.equal(result.externalIds.malId, 12345);

    assert.equal(result.titles.default, 'Example Anime');
    assert.equal(result.titles.english, 'Example Anime English');
    assert.equal(result.titles.japanese, '例のアニメ');

    assert.equal(result.images.image, 'https://example.com/image.webp');
    assert.equal(result.images.small, 'https://example.com/small.webp');
    assert.equal(result.images.large, 'https://example.com/large.webp');

    assert.equal(result.episodes, 12);
    assert.equal(result.score, 8.5);
    assert.deepEqual(result.genres, [{ externalIds: { malId: 1 }, name: 'Action' }]);
    assert.deepEqual(result.studios, [{ externalIds: { malId: 1 }, name: 'Example Studio' }]);
});

test('normalizes provider-specific IDs without a MAL ID', () => {
    const result = normalizeAnime({
        provider_id: 'custom-123',
        title: 'Provider Anime',
    }, 'custom-provider');

    assert.equal(result.id, 'custom-provider:custom-123');
    assert.equal(result.provider, 'custom-provider');
    assert.equal(result.providerId, 'custom-123');
    assert.equal(result.externalIds.malId, null);
});

test('uses JPEG images when WebP images are unavailable', () => {
    const anime = {
        mal_id: 10,
        title: 'JPEG Anime',
        images: {
            jpg: {
                image_url: 'https://example.com/image.jpg',
                small_image_url: 'https://example.com/small.jpg',
                large_image_url: 'https://example.com/large.jpg',
            },
        },
    };

    const result = normalizeAnime(anime, 'tenrai');

    assert.equal(result.images.image, 'https://example.com/image.jpg');
    assert.equal(result.images.small, 'https://example.com/small.jpg');
    assert.equal(result.images.large, 'https://example.com/large.jpg');
});

test('provides defaults for missing optional fields', () => {
    const result = normalizeAnime({
        mal_id: 20,
        title: 'Minimal Anime',
    }, 'tenrai');

    assert.equal(result.synopsis, '');
    assert.equal(result.episodes, null);
    assert.equal(result.score, null);
    assert.equal(result.airing, false);
    assert.deepEqual(result.genres, []);
    assert.deepEqual(result.studios, []);
});

test('rejects invalid anime records', () => {
    assert.throws(
        () => normalizeAnime(null, 'tenrai'),
        TypeError,
    );

    assert.throws(
        () => normalizeAnime({ title: 'Missing ID' }, 'tenrai'),
        /missing its provider ID/,
    );
});

test('normalizes anime lists', () => {
    const result = normalizeAnimeList([
        sampleAnime,
        { mal_id: 67890, title: 'Another Anime' },
    ], 'tenrai');

    assert.equal(result.length, 2);
    assert.equal(result[0].id, 'tenrai:12345');
    assert.equal(result[1].id, 'tenrai:67890');
});

test('returns an empty list for invalid list input', () => {
    assert.deepEqual(normalizeAnimeList(null, 'tenrai'), []);
});

test('normalizes paginated anime responses', () => {
    const pagination = {
        current_page: 1,
        has_next_page: true,
    };

    const result = normalizeAnimeResponse({
        data: [sampleAnime],
        pagination,
    }, 'tenrai');

    assert.equal(result.data.length, 1);
    assert.equal(result.data[0].id, 'tenrai:12345');
    assert.deepEqual(result.pagination, pagination);
});

test('handles missing response data', () => {
    const result = normalizeAnimeResponse({}, 'tenrai');

    assert.deepEqual(result.data, []);
    assert.equal(result.pagination, null);
});
