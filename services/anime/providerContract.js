export const PROVIDER_OPERATIONS = Object.freeze([
    'seasonNow',
    'seasonUpcoming',
    'seasonPast',
    'animeById',
    'search',
    'genres',
    'top',
    'recommendations',
    'random',
    'characters',
    'animeStaff',
    'animeReviews',
    'animeRelations',
    'characterSearch',
    'characterById',
    'peopleSearch',
    'personById',
    'producerSearch',
    'producerById',
]);

/**
 * @typedef {Object} AnimeProvider
 * @property {string} id
 * @property {string} name
 * @property {Record<string, boolean>} capabilities
 * @property {Object} [methods]
 * @property {Function} [methods.seasonNow]
 * @property {Function} [methods.seasonUpcoming]
 * @property {Function} [methods.seasonPast]
 * @property {Function} [methods.animeById]
 * @property {Function} [methods.search]
 * @property {Function} [methods.genres]
 * @property {Function} [methods.top]
 * @property {Function} [methods.recommendations]
 * @property {Function} [methods.random]
 * @property {Function} [methods.characters]
 * @property {Function} [methods.animeStaff]
 * @property {Function} [methods.animeReviews]
 * @property {Function} [methods.animeRelations]
 * @property {Function} [methods.characterSearch]
 * @property {Function} [methods.characterById]
 * @property {Function} [methods.peopleSearch]
 * @property {Function} [methods.personById]
 * @property {Function} [methods.producerSearch]
 * @property {Function} [methods.producerById]
 */

export class UnsupportedProviderOperationError extends Error {
    constructor(provider, operation) {
        super(
            `Provider "${provider}" does not support the "${operation}" operation`,
        );

        this.name = 'UnsupportedProviderOperationError';
        this.code = 'UNSUPPORTED_PROVIDER_OPERATION';
        this.status = 501;
        this.provider = provider;
        this.operation = operation;
    }
}

/**
 * Validates an adapter before it is registered.
 *
 * @param {AnimeProvider} provider
 * @returns {AnimeProvider}
 */
export function validateProvider(provider) {
    if (!provider || typeof provider !== 'object') {
        throw new TypeError('Anime provider must be an object');
    }

    if (
        typeof provider.id !== 'string' ||
        !/^[a-z0-9-]+$/.test(provider.id)
    ) {
        throw new TypeError(
            'Anime provider must have a valid lowercase ID',
        );
    }

    if (typeof provider.name !== 'string' || !provider.name.trim()) {
        throw new TypeError('Anime provider must have a name');
    }

    if (
        !provider.capabilities ||
        typeof provider.capabilities !== 'object' ||
        Array.isArray(provider.capabilities)
    ) {
        throw new TypeError(
            `Provider "${provider.id}" must declare its capabilities`,
        );
    }

    for (const operation of PROVIDER_OPERATIONS) {
        const supported = provider.capabilities[operation];

        if (typeof supported !== 'boolean') {
            throw new TypeError(
                `Provider "${provider.id}" must explicitly declare whether it supports "${operation}"`,
            );
        }

        const method = provider[operation];

        if (supported && typeof method !== 'function') {
            throw new TypeError(
                `Provider "${provider.id}" declares "${operation}" as supported but does not implement it`,
            );
        }
    }

    return provider;
}

/**
 * Checks whether a provider supports an operation.
 *
 * @param {AnimeProvider} provider
 * @param {string} operation
 * @returns {boolean}
 */
export function supportsOperation(provider, operation) {
    return provider.capabilities[operation] === true;
}

/**
 * Executes a provider operation or reports that it is unsupported.
 *
 * @param {AnimeProvider} provider
 * @param {string} operation
 * @param {...any} args
 * @returns {Promise<any>}
 */
export async function executeProviderOperation(
    provider,
    operation,
    ...args
) {
    if (!PROVIDER_OPERATIONS.includes(operation)) {
        throw new Error(`Unknown anime provider operation: ${operation}`);
    }

    if (!supportsOperation(provider, operation)) {
        throw new UnsupportedProviderOperationError(
            provider.id,
            operation,
        );
    }

    return provider[operation](...args);
}