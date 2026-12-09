
import TenraiProvider from './providers/tenrai.js';
import JikanProvider from './providers/jikan.js';

import {
    registerProvider,
    hasProvider,
} from './providerRegistry.js';

const builtInProviders = [
    TenraiProvider,
    JikanProvider,
];

let initialized = false;

/**
 * Registers the application's built-in anime providers.
 */
export function registerAnimeProviders() {
    if (initialized) return;

    for (const provider of builtInProviders) {
        if (!hasProvider(provider.id)) {
            registerProvider(provider);
        }
    }

    initialized = true;
}
