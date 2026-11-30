import { err, ok, Result } from "@l3dev/result";
import { MIMEType } from "whatwg-mimetype";
import * as YAML from "yaml";

import type { HttpRequestInterface } from "./HttpRequestInterface";

export const DEFAULT_FETCH_TIMEOUT_MS = 30 * 1000; // 30s

export type FetchOptions = {
	timeoutMs?: number;
	enforceProtocol?: string;
	abortController?: AbortController;
	onRedirect?: "follow" | "error" | "return";
};

export class FetchClient {
	constructor(
		protected readonly baseUrl: string | URL | null,
		protected readonly headers: HeadersInit = {}
	) {}

	public async fetch<const Request extends HttpRequestInterface>(
		request: Request,
		options?: FetchOptions
	) {
		const { path, headers: headersInit, ...contract } = request.buildRequest();
		const url = new URL(path, this.baseUrl ?? undefined);

		if (options?.enforceProtocol && url.protocol !== options.enforceProtocol) {
			return err("REFUSED_PROTOCOL", {
				message: `Refusing request to "${url.toString()}", must have enforced protocol "${options.enforceProtocol}"`,
				protocol: url.protocol
			});
		}

		const controller = options?.abortController ?? new AbortController();

		const headers = this.mergeHeaders(this.headers, headersInit ?? {});
		const promise = fetch(url, {
			...contract,
			headers,
			redirect: !options?.onRedirect || options.onRedirect === "follow" ? "follow" : "manual",
			signal: controller.signal
		});

		const timeout = setTimeout(
			() => controller.abort(),
			options?.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS
		);

		const result = await Result.fromPromise(promise, {
			onError: { type: request.name as Request["name"] }
		});

		clearTimeout(timeout);

		if (!result.ok) {
			return err(result.type, {
				error: { name: result.context.error.name, message: result.context.error.message }
			});
		}

		const response = result.value;
		if (options?.onRedirect === "error" && response.status >= 300 && response.status < 400) {
			return err("REFUSED_REDIRECT", {
				message: `Request to "${url.toString()}" responded with a redirect`,
				status: response.status,
				requestedLocation: response.headers.get("Location")
			});
		}

		return result;
	}

	public async fetchAndDecode<const Request extends HttpRequestInterface>(
		request: Request,
		options?: FetchOptions
	) {
		const result = await this.fetch(request, options);
		if (!result.ok) {
			return result;
		}

		const response = result.value;
		const fileExtension = new URL(response.url).pathname.split(".").pop();

		const mimeType = MIMEType.parse(response.headers.get("Content-Type") ?? "text/plain");

		let promise: Promise<any>;
		if (mimeType?.subtype === "json" || fileExtension === "json") {
			promise = response.json();
		} else if (
			mimeType?.subtype === "yaml" ||
			fileExtension === "yaml" ||
			fileExtension === "yml"
		) {
			promise = response.text().then((body) => YAML.parse(body));
		} else {
			promise = response.text();
		}

		const parseResult = await Result.fromPromise(promise, {
			onError: { type: `${request.name as Request["name"]}_DECODE` }
		});
		if (!parseResult.ok) {
			return parseResult;
		}

		return ok({
			response,
			body: parseResult.value as Request["decodedType"]
		});
	}

	public async serializeResponse(response: Response, body?: any) {
		return {
			url: response.url,
			status: response.status,
			statusText: response.statusText,
			headers: Object.fromEntries(response.headers.entries()),
			body: body ?? (response.body ? await response.text() : null)
		};
	}

	private mergeHeaders(...headers: HeadersInit[]) {
		const result = new Headers(headers[0]);

		for (const source of headers.slice(1)) {
			for (const [key, value] of new Headers(source).entries()) {
				if (value === undefined) {
					result.delete(key);
				} else {
					result.append(key, value);
				}
			}
		}

		return result;
	}
}
