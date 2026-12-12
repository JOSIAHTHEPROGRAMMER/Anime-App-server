import test from 'node:test';
import assert from 'node:assert/strict';

import { AnimeService } from '../services/animeService.js';
import { normalizeTitle, resolveTitle } from '../services/anime/titleResolver.js';

/** Makes the next searches return these anime, in this order. */
function stubSearch(t, results) {
    t.mock.method(AnimeService, 'search', async () => ({ data: results }));
}

function anime(malId, title, english = null) {
    return { externalIds: { malId }, titles: { default: title, english } };
}

test('normalizeTitle ignores case, accents and punctuation', () => {
    assert.equal(
        normalizeTitle('Fullmetal Alchemist: Brotherhood'),
        normalizeTitle('fullmetal  alchemist brotherhood'),
    );
    assert.equal(normalizeTitle('Pokémon'), 'pokemon');
    assert.equal(normalizeTitle('例のアニメ'), '');
});

test('resolveTitle accepts an exact title match', async (t) => {
    stubSearch(t, [anime(1, 'Naruto Shippuden'), anime(2, 'Naruto')]);

    const result = await resolveTitle('Naruto');

    assert.equal(result.externalIds.malId, 2);
});

test('resolveTitle matches on the English title too', async (t) => {
    stubSearch(t, [anime(5, 'Shingeki no Kyojin', 'Attack on Titan')]);

    const result = await resolveTitle('attack on titan');

    assert.equal(result.externalIds.malId, 5);
});

test('resolveTitle accepts a title extended with more words', async (t) => {
    stubSearch(t, [anime(9, 'Demon Slayer: Kimetsu no Yaiba')]);

    const result = await resolveTitle('Demon Slayer');

    assert.equal(result.externalIds.malId, 9);
});

test('resolveTitle rejects loose matches', async (t) => {
    // Contains the words, but does not start with them.
    stubSearch(t, [anime(7, 'The Story of Death Note')]);

    assert.equal(await resolveTitle('Death Note'), null);
});

test('resolveTitle skips results with no MAL id', async (t) => {
    stubSearch(t, [{ externalIds: { malId: null }, titles: { default: 'Naruto' } }]);

    assert.equal(await resolveTitle('Naruto'), null);
});

test('resolveTitle returns null without searching for unusable input', async (t) => {
    stubSearch(t, [anime(1, 'Naruto')]);

    assert.equal(await resolveTitle(42), null);
    assert.equal(await resolveTitle('   '), null);
    assert.equal(await resolveTitle('例のアニメ'), null);
    assert.equal(AnimeService.search.mock.callCount(), 0);
});