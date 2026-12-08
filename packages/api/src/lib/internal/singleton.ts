/**
 * Shared module-level ConvexClient singleton.
 *
 * Used by:
 * - `setupVersetools()` to reuse it instead of creating a new one
 */
import type { ConvexClient, ConvexClientOptions } from "convex/browser";

let _singletonClient: ConvexClient | null = null;
let _singletonUrl: string | null = null;
// Options the singleton was created with (see client_options.ts).
let _singletonOptions: ConvexClientOptions = {};

// ---------------------------------------------------------------------------
// Deferred subscription queue for transport.decode → setupAuth coordination.
//
// Problem: SvelteKit's transport.decode (which calls createDetachedQuery)
// runs BEFORE component initialization (where setupAuth calls client.setAuth).
// If subscriptions fire immediately, they hit the server without auth,
// causing Unauthenticated errors and overwriting SSR data for soft-auth queries.
//
// Solution: transport.decode queues subscriptions via deferSubscription().
// ---------------------------------------------------------------------------
let _deferredSubscriptions: Array<() => void> | null = [];

// Set by the first flush and never reset (not even by disconnectVersetools):
// loads that run before it belong to the initial page hydration.
let _hasFlushedOnce = false;

// Teardown hooks run by disconnectVersetools(), e.g. to dispose route-scoped
// queries. Registered by callers so this core module does not depend on them.
const _closeListeners = new Set<() => void>();

/**
 * Run `fn` whenever `disconnectVersetools()` closes the client.
 * @internal
 */
export function onVersetoolsDisconnect(fn: () => void): void {
	_closeListeners.add(fn);
}

/**
 * Queue a subscription to fire after auth is ready.
 * If already flushed (auth ready), fires immediately.
 */
export function deferSubscription(fn: () => void): void {
	if (_deferredSubscriptions === null) {
		// Already flushed — auth is ready, fire immediately
		fn();
	} else {
		_deferredSubscriptions.push(fn);
	}
}

/**
 * Flush all deferred subscriptions and switch to immediate mode.
 *
 * Safe to call multiple times — subsequent calls are no-ops.
 */
export function flushDeferredSubscriptions(): void {
	_hasFlushedOnce = true;
	if (_deferredSubscriptions === null) return;
	const pending = _deferredSubscriptions;
	_deferredSubscriptions = null; // Switch to immediate mode
	for (const fn of pending) fn();
}

/**
 * Whether the app is still hydrating the initial server-rendered page, i.e.
 * `setupVersetools()` has not flushed deferred subscriptions yet.
 * SvelteKit runs universal `load` functions for the initial page in this window.
 * @internal
 */
export function isInitialHydration(): boolean {
	return !_hasFlushedOnce;
}

export function getSingletonClient(): ConvexClient | null {
	if (_singletonClient?.closed) {
		_singletonClient = null;
		_singletonUrl = null;
		_singletonOptions = {};
		return null;
	}
	return _singletonClient;
}

/**
 * Close the app-scoped ConvexClient and clear the singleton.
 *
 * The client is shared app-wide (Svelte context hooks, SSR transport,
 * detached queries), so it is intentionally NOT closed when the component
 * that called `setupVersetools()` unmounts — doing so broke remounts and HMR.
 * Call this for explicit teardown instead, e.g. in tests or when an
 * embedded widget is removed from the page.
 *
 * After closing, the next `setupVersetools()` call creates a
 * fresh client (and may use a different deployment URL).
 */
export async function disconnectVersetools(): Promise<void> {
	const client = _singletonClient;
	_singletonClient = null;
	_singletonUrl = null;
	_singletonOptions = {};
	// Restore defer mode so the next init cycle coordinates with setupAuth
	// again instead of firing subscriptions immediately.
	_deferredSubscriptions = [];
	for (const fn of _closeListeners) fn();
	if (client && !client.closed) {
		await client.close();
	}
}

export function getSingletonUrl(): string | null {
	return _singletonUrl;
}

/** Options the current client was created with. */
export function getSingletonOptions(): ConvexClientOptions {
	return _singletonOptions;
}

export function setSingleton(
	url: string,
	client: ConvexClient,
	options: ConvexClientOptions = {}
): void {
	_singletonUrl = url;
	_singletonClient = client;
	_singletonOptions = options;
}

/**
 * Get the module-level ConvexClient singleton.
 * Works anywhere (hooks, transport, utilities) — does not require Svelte context.
 *
 * @throws If `setupVersetools()` has not been called yet.
 */
// ---------------------------------------------------------------------------
// Server-side token indirection for AsyncLocalStorage.
//
// server-token.ts (server-only) registers a getter via _setServerTokenGetter
// that reads from AsyncLocalStorage. convexLoad and createConvexHttpClient
// call _getServerToken() to auto-read the token during SSR — without
// importing node:async_hooks themselves (which would break in the browser).
// ---------------------------------------------------------------------------
let _serverTokenGetter: (() => string | undefined) | null = null;

/**
 * Register a function that retrieves the current request's auth token.
 * Called once by `server-token.ts` on import (side-effect registration).
 * @internal
 */
export function _setServerTokenGetter(getter: () => string | undefined): void {
	_serverTokenGetter = getter;
}

/**
 * Read the auth token for the current request, if available.
 * Returns `undefined` when `withServerConvexToken` is not active or
 * when the server-token module has not been imported.
 * @internal
 */
export function _getServerToken(): string | undefined {
	return _serverTokenGetter?.();
}

export function getVersetoolsClient(): ConvexClient {
	const client = getSingletonClient();
	if (!client) {
		throw new Error("Convex client not initialized. Call setupVersetools() first.");
	}
	return client;
}

/**
 * Get the stored Convex deployment URL.
 *
 * @throws If `setupVersetools()` has not been called yet.
 */
export function getVersetoolsUrl(): string {
	if (!_singletonUrl) {
		throw new Error("Convex URL not set. Call setupVersetools() first.");
	}
	return _singletonUrl;
}
