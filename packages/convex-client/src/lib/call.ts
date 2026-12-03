import { err, ok, type Err } from "@l3dev/result";
import { isConvexResultError } from "@versetools/core/errors";

/** Retry after this much time (ms), based on the retry number. */
const RETRY_BACKOFF = [500, 2000];
const RETRY_JITTER = 100;

export type RetryOptions = {
	backoffs?: number[];
	jitter?: number;
};

export type CallErrs =
	| Err<string & {}, any>
	| Err<"NETWORK_ERROR", { error: unknown }>
	| Err<"UNKNOWN_ERROR", { error: unknown }>;

function isNetworkError(error: unknown): boolean {
	return error instanceof TypeError && /network|failed to fetch|load failed/i.test(error.message);
}

export async function callWithErrorHandling<T>(
	call: () => Promise<T>,
	{ backoffs = RETRY_BACKOFF, jitter = RETRY_JITTER }: RetryOptions = {}
) {
	try {
		const result = await call();
		return ok(result);
	} catch (error) {
		if (isConvexResultError(error)) {
			const { type, context } = error.data;
			return err(type as string & {}, context);
		} else if (isNetworkError(error)) {
			if (backoffs.length) {
				const backoff = backoffs[0];
				const wait = backoff + jitter * Math.random();
				await new Promise((resolve) => setTimeout(resolve, wait));
				return callWithErrorHandling(call, {
					backoffs: backoffs.slice(1),
					jitter
				});
			}

			return err("NETWORK_ERROR", {
				error
			});
		}
		return err("UNKNOWN_ERROR", {
			error
		});
	}
}
