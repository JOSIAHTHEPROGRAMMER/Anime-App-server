
import { validateProvider } from './providerContract.js';

const providers = new Map();

/**
 * Registers an anime provider.
 *
 * @param {import('./providerContract.js').AnimeProvider} provider
 */
export function registerProvider(provider) {
    validateProvider(provider);

    if (providers.has(provider.id)) {
        throw new Error(
            `Anime provider "${provider.id}" is already registered`,
        );
    }

    providers.set(provider.id, provider);
}

/**
 * Retrieves a registered provider by ID.
 *
 * @param {string} id
 */
export function getProvider(id) {
    const provider = providers.get(id);

    if (!provider) {
        throw new Error(`Anime provider "${id}" is not registered`);
    }

    return provider;
}

/**
 * Retrieves the configured default provider.
 */
export function getDefaultProvider() {
    const providerId = process.env.ANIME_PROVIDER ?? 'tenrai';

    return getProvider(providerId);
}

/**
 * Returns metadata for all registered providers.
 */
export function getRegisteredProviders() {
    return Array.from(providers.values(), (provider) => ({
        id: provider.id,
        name: provider.name,
        capabilities: { ...provider.capabilities },
    }));
}

/**
 * Checks whether a provider is registered.
 *
 * @param {string} id
 */
export function hasProvider(id) {
    return providers.has(id);
}
