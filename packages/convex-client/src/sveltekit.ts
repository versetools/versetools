import type { RequestEvent } from "@sveltejs/kit";

import {
	createHttpClient,
	createWebsocketClient,
	type HttpClientOptions,
	type WebsocketClientOptions
} from "./client";

export function createSveltekitHttpClient<T extends HttpClientOptions>(options: T) {
	const client = createHttpClient(options);
	return Object.assign(client, {
		withEvent: function (event: RequestEvent) {
			const token = (event.locals as { token?: string }).token;
			return token ? client.asUser(token) : client;
		}
	});
}

export function createSveltekitWebsocketClient<T extends WebsocketClientOptions>(options: T) {
	const client = createWebsocketClient(options);
	return Object.assign(client, {
		withEvent: function (event: RequestEvent) {
			const token = (event.locals as { token?: string }).token;
			return token ? client.asUser(token) : client;
		}
	});
}
