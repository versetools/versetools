import { ConvexClient, type ConvexClientOptions, type MutationOptions } from "convex/browser";
import {
	type FunctionReference,
	type FunctionArgs,
	type FunctionReturnType,
	getFunctionName
} from "convex/server";
import type { Value } from "convex/values";
import type { UseQueryOptions, UseQueryReturn } from "convex-svelte";
import { BROWSER } from "esm-env";
import { getContext, setContext, untrack } from "svelte";

import { argsKeyEqual, jsonEqualArgs, SKIP, type Skip } from "./internal/args.js";
import { parseArgsWithSkip } from "./internal/args.svelte.js";
import { warnIgnoredOptions, withServerDisabled } from "./internal/client-options.js";
import { isClientActive } from "./internal/client-status.js";
import {
	getVersetoolsClient,
	getSingletonClient,
	getSingletonOptions,
	getSingletonUrl,
	setSingleton,
	flushDeferredSubscriptions
} from "./internal/singleton.js";

const _contextKey = "$$_versetoolsApiConvexClient";

export const useVersetoolsClient = (): ConvexClient => {
	const client = getContext(_contextKey) as ConvexClient | undefined;
	if (!client) {
		throw new Error(
			"No ConvexClient was found in Svelte context. Did you forget to call setupVersetools() in a parent component?"
		);
	}
	return client;
};

export const setVersetoolsConvexClientContext = (client: ConvexClient): ConvexClient => {
	return setContext(_contextKey, client);
};

export const setupVersetools = (url: string, options: ConvexClientOptions = {}): ConvexClient => {
	if (!url || typeof url !== "string") {
		throw new Error("Expected string url property for setupVersetools");
	}

	// Reuse the module-level singleton if a previous mount created it.
	// Only one deployment per app is supported — fail loudly instead of
	// silently handing back a client for a different URL.
	const existing = getSingletonClient();
	if (existing && getSingletonUrl() !== url) {
		throw new Error(
			`setupVersetools() was called with ${url}, but the Convex client is already initialized for ${getSingletonUrl()}. ` +
				"Only one deployment per app is supported. Call disconnectVersetools() first to switch deployments."
		);
	}
	if (existing) {
		warnIgnoredOptions("setupVersetools", getSingletonOptions(), options);
	}
	const client = existing ?? new ConvexClient(url, withServerDisabled(options));
	if (!existing) {
		setSingleton(url, client, options);
	}

	setVersetoolsConvexClientContext(client);

	// Fallback: flush deferred subscriptions for apps that don't call setupAuth.
	// If setupAuth IS called (which flushes synchronously), this is a no-op.
	if (BROWSER) {
		queueMicrotask(() => flushDeferredSubscriptions());
	}

	// The client is app-scoped (shared by context hooks, SSR transport, and
	// detached queries), so it is intentionally NOT closed when this component
	// unmounts — that broke remounts and HMR. Use disconnectVersetools() for
	// explicit teardown, e.g. in tests.
	return client;
};

// Note that swapping out the current Convex client is not supported.
/**
 * Subscribe to a Convex query and return a reactive query result object.
 * Pass reactive args object or a closure returning args to update args reactively.
 *
 * Supports React-style `"skip"` to avoid subscribing:
 *   useVersetoolsQuery(api.users.get, () => (isAuthed ? {} : 'skip'))
 *
 * @param query - a FunctionReference like `api.dir1.dir2.filename.func`.
 * @param args - Arguments object / closure, or the string `"skip"` (or a closure returning it).
 * @param options - UseQueryOptions like `initialData` and `keepPreviousData`.
 * @returns an object containing data, isLoading, error, and isStale.
 */
export function useVersetoolsQuery<Query extends FunctionReference<"query">>(
	query: Query,
	args?: FunctionArgs<Query> | "skip" | (() => FunctionArgs<Query> | "skip"),
	options?: UseQueryOptions<Query> | (() => UseQueryOptions<Query>)
): UseQueryReturn<Query>;
export function useVersetoolsQuery<Query extends FunctionReference<"query">>(
	query: Query,
	args: FunctionArgs<Query> | "skip" | (() => FunctionArgs<Query> | "skip") = {},
	options: UseQueryOptions<Query> | (() => UseQueryOptions<Query>) = {}
): UseQueryReturn<Query> {
	const client = useVersetoolsClient();
	if (typeof query === "string") {
		throw new Error("Query must be a functionReference object, not a string");
	}

	const state: {
		result: FunctionReturnType<Query> | Error | undefined;
		// The last result we actually received, if this query has ever received one.
		lastResult: FunctionReturnType<Query> | Error | undefined;
		// The args (query key) of the last result that was received.
		argsForLastResult: FunctionArgs<Query> | Skip | undefined;
		// If the args have never changed, fine to use initialData if provided.
		haveArgsEverChanged: boolean;
		// Counts the answers received. An answer equal to the stored result (a primitive such
		// as a string) leaves `result` unchanged, so it alone would not recompute `syncResult`.
		updates: number;
	} = $state({
		result: parseOptions(options).initialData,
		lastResult: undefined,
		argsForLastResult: undefined,
		haveArgsEverChanged: false,
		updates: 0
	});

	// When args change we need to unsubscribe to the old query and subscribe
	// to the new one.
	$effect(() => {
		const argsObject = parseArgsWithSkip(args);

		// If skipped, don't create any subscription
		if (argsObject === SKIP) {
			// Clear transient result to mimic React: not loading, no data
			state.result = undefined;
			state.argsForLastResult = SKIP;
			return;
		}

		if (!isClientActive(client)) {
			return;
		}

		// `++` also reads the count. Untracked, so a client that answers inside `onUpdate` doesn't
		// make this effect depend on the count and resubscribe in a loop.
		const countAnswer = () => untrack(() => state.updates++);

		const unsubscribe = client.onUpdate(
			query,
			argsObject,
			(dataFromServer) => {
				const copy = structuredClone(dataFromServer);
				state.result = copy;
				state.argsForLastResult = argsObject;
				state.lastResult = copy;
				countAnswer();
			},
			(e: Error) => {
				state.result = e;
				state.argsForLastResult = argsObject;
				const copy = structuredClone(e);
				state.lastResult = copy;
				countAnswer();
			}
		);

		// Cleanup on args change/unmount
		return unsubscribe;
	});

	/*
	 ** staleness & args tracking **
	 * Are the args (the query key) the same as the last args we received a result for?
	 */
	const currentArgs = $derived(parseArgsWithSkip(args));
	const initialArgs = parseArgsWithSkip(args);

	const sameArgsAsLastResult = $derived(
		state.argsForLastResult !== undefined &&
			currentArgs !== SKIP &&
			state.argsForLastResult !== SKIP &&
			jsonEqualArgs(
				state.argsForLastResult as Record<string, Value>,
				currentArgs as Record<string, Value>
			)
	);

	const staleAllowed = $derived(
		!!parseOptions(options).keepPreviousData && state.lastResult !== undefined
	);
	const isSkipped = $derived(currentArgs === SKIP);

	// Once args change, move off of initialData.
	$effect(() => {
		if (!untrack(() => state.haveArgsEverChanged)) {
			const curr = parseArgsWithSkip(args);
			if (!argsKeyEqual(initialArgs, curr)) {
				state.haveArgsEverChanged = true;
				const opts = parseOptions(options);
				if (opts.initialData !== undefined) {
					state.argsForLastResult =
						initialArgs === SKIP
							? SKIP
							: ($state.snapshot(initialArgs as Record<string, unknown>) as Record<string, Value>);
					state.lastResult = opts.initialData;
				}
			}
		}
	});

	/*
	 ** compute sync result **
	 * Return value or undefined; never an error object.
	 */
	const syncResult: FunctionReturnType<Query> | undefined = $derived.by(() => {
		if (isSkipped) return undefined;

		const opts = parseOptions(options);
		if (opts.initialData !== undefined && !state.haveArgsEverChanged) {
			return state.result;
		}

		let value;
		try {
			value = !isClientActive(client)
				? undefined
				: client.client.localQueryResult(
						getFunctionName(query),
						currentArgs as Record<string, Value>
					);
		} catch (e) {
			if (!(e instanceof Error)) {
				console.error("threw non-Error instance", e);
				throw e;
			}
			value = e;
		}
		// Touch the reactive answer count so every answer retriggers computations, also one
		// equal to the stored result
		void state.updates;
		return value;
	});

	const result = $derived.by(() => {
		return syncResult !== undefined ? syncResult : staleAllowed ? state.lastResult : undefined;
	});

	const isStale = $derived(
		!isSkipped &&
			syncResult === undefined &&
			staleAllowed &&
			!sameArgsAsLastResult &&
			result !== undefined
	);

	const data = $derived.by(() => {
		if (result instanceof Error) return undefined;
		return result;
	});

	const error = $derived.by(() => {
		if (result instanceof Error) return result;
		return undefined;
	});

	/*
	 ** public shape **
	 * This TypeScript cast promises data is not undefined if error and isLoading are checked first.
	 */
	return {
		get data() {
			return data;
		},
		get isLoading() {
			return isSkipped ? false : error === undefined && data === undefined;
		},
		get error() {
			return error;
		},
		get isStale() {
			return isSkipped ? false : isStale;
		}
	} as UseQueryReturn<Query>;
}

// options can be an object or a closure
function parseOptions<Query extends FunctionReference<"query">>(
	options: UseQueryOptions<Query> | (() => UseQueryOptions<Query>)
): UseQueryOptions<Query> {
	if (typeof options === "function") {
		options = options();
	}
	return $state.snapshot(options);
}

/* -------------------------------------------------------------------------- */
/*                      useMutation / useAction wrappers                      */
/* -------------------------------------------------------------------------- */

/**
 * Get a callable function for a Convex mutation.
 *
 * Uses the module-level singleton (`getVersetoolsClient()`), so it works in
 * `.svelte` components **and** plain `.ts` / `.js` files — anywhere after
 * `setupVersetools()` has been called.
 *
 * ```svelte
 * const sendMessage = useVersetoolsMutation(api.messages.send);
 * await sendMessage({ body: "hi" });
 *
 * // With optimistic update (at call site):
 * await sendMessage({ body: "hi" }, {
 *   optimisticUpdate: (store) => {
 *     store.setQuery(api.messages.list, { muteWords: [] }, [...]);
 *   }
 * });
 * ```
 *
 * @param mutation - A FunctionReference for the mutation to run.
 * @returns A function `(args, options?) => Promise<ReturnType>`.
 */
export function useVersetoolsMutation<Mutation extends FunctionReference<"mutation">>(
	mutation: Mutation
): (
	args: FunctionArgs<Mutation>,
	options?: MutationOptions
) => Promise<FunctionReturnType<Mutation>> {
	return (args: FunctionArgs<Mutation>, options?: MutationOptions) =>
		getVersetoolsClient().mutation(mutation, args, options);
}

/**
 * Get a callable function for a Convex action.
 *
 * Uses the module-level singleton (`getVersetoolsClient()`), so it works in
 * `.svelte` components **and** plain `.ts` / `.js` files — anywhere after
 * `setupVersetools()` has been called.
 *
 * ```svelte
 * const generateUrl = useVersetoolsAction(api.files.generateUploadUrl);
 * const url = await generateUrl({});
 * ```
 *
 * @param action - A FunctionReference for the action to run.
 * @returns A function `(args) => Promise<ReturnType>`.
 */
export function useVersetoolsAction<Action extends FunctionReference<"action">>(
	action: Action
): (args: FunctionArgs<Action>) => Promise<FunctionReturnType<Action>> {
	return (args: FunctionArgs<Action>) => getVersetoolsClient().action(action, args);
}
