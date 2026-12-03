import { Result, type Ok, type UnwrapResult } from "@l3dev/result";
import type {
	ConvexClient,
	ConvexHttpClient,
	HttpMutationOptions,
	MutationOptions
} from "convex/browser";
import type {
	ArgsAndOptions,
	FunctionArgs,
	FunctionReference,
	FunctionReturnType,
	OptionalRestArgs
} from "convex/server";

import { callWithErrorHandling, type CallErrs, type RetryOptions } from "./call";

type SafeCallMixin<T extends ConvexClient | ConvexHttpClient> = {
	isSafeClient: true;
	safeQuery: <Query extends FunctionReference<"query">>(
		query: Query,
		args: FunctionArgs<Query>,
		options?: { retryOptions?: RetryOptions }
	) => Promise<UnwrapResult<Ok<Awaited<FunctionReturnType<Query>>> | CallErrs>>;
	safeMutation: <Mutation extends FunctionReference<"mutation">>(
		mutation: Mutation,
		...[args, options]: ArgsAndOptions<
			Mutation,
			(T extends ConvexHttpClient ? HttpMutationOptions : MutationOptions) & {
				retryOptions?: RetryOptions;
			}
		>
	) => Promise<UnwrapResult<Ok<Awaited<FunctionReturnType<Mutation>>> | CallErrs>>;
	safeAction: <Action extends FunctionReference<"action">>(
		action: Action,
		...[args, options]: ArgsAndOptions<Action, { retryOptions?: RetryOptions }>
	) => Promise<UnwrapResult<Ok<Awaited<FunctionReturnType<Action>>> | CallErrs>>;
};

export type SafeCallClient<T extends ConvexClient | ConvexHttpClient> = T & SafeCallMixin<T>;

export function isSafeClient<T extends ConvexClient | ConvexHttpClient>(
	client: T | SafeCallClient<T>
): client is SafeCallClient<T> {
	return (client as SafeCallClient<T>).isSafeClient === true;
}

export function safeCallMixin<T extends ConvexClient | ConvexHttpClient>(
	original: T
): SafeCallClient<T> {
	if (isSafeClient(original)) {
		return original as SafeCallClient<T>;
	}

	const mixin: SafeCallMixin<T> = {
		isSafeClient: true,
		async safeQuery(query, args, options) {
			return Result.unwrap(
				await callWithErrorHandling(() => original.query(query, args), options?.retryOptions)
			);
		},
		async safeMutation(mutation, ...[args, options]) {
			const { retryOptions, ...mutationOptions } = options ?? {};
			return Result.unwrap(
				await callWithErrorHandling(
					() => original.mutation(mutation, args, mutationOptions as any),
					retryOptions
				)
			);
		},
		async safeAction(action, ...[args, options]) {
			const { retryOptions } = options ?? {};
			return Result.unwrap(
				await callWithErrorHandling(() => original.action(action, args), retryOptions)
			);
		}
	};

	return Object.assign(original, mixin);
}

/**
 * Copy of `Unsubscribe<T>` from `convex/browser/simple_client.ts`
 */
export type Subscription<Query extends FunctionReference<"query">> = {
	/** Stop calling callback when query results changes. If this is the last listener on this query, stop received updates. */
	(): void;
	/** Stop calling callback when query results changes. If this is the last listener on this query, stop received updates. */
	unsubscribe(): void;
	/** Get the last known value, possibly with local optimistic updates applied. */
	getCurrentValue(): Query["_returnType"] | undefined;
};

export type WatchHandle<Query extends FunctionReference<"query">> = {
	onResult: (fn: (result: FunctionReturnType<Query>) => unknown) => WatchHandle<Query>;
	onError: (fn: (error: Error) => unknown) => WatchHandle<Query>;
	subscribe: () => Subscription<Query>;
};

type WatcherMixin = {
	isWatcherClient: true;
	watch: <Query extends FunctionReference<"query">>(
		query: Query,
		...[args]: OptionalRestArgs<Query>
	) => WatchHandle<Query>;
};

export type WatcherClient<T extends ConvexClient> = T & WatcherMixin;

export function isWatcherClient<T extends ConvexClient>(
	client: T | WatcherClient<T>
): client is WatcherClient<T> {
	return (client as WatcherClient<T>).isWatcherClient === true;
}

export function watcherMixin<T extends ConvexClient>(original: T): WatcherClient<T> {
	const mixin: WatcherMixin = {
		isWatcherClient: true,
		watch(query, ...[args]) {
			let resultCallback: (result: unknown) => unknown;
			let errorCallback: ((error: Error) => unknown) | undefined = undefined;

			return {
				onResult(fn) {
					resultCallback = fn;
					return this;
				},
				onError(fn) {
					errorCallback = fn;
					return this;
				},
				subscribe() {
					return original.onUpdate(query, args, resultCallback, errorCallback);
				}
			};
		}
	};

	return Object.assign(original, mixin);
}
