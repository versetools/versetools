import { ConvexHttpClient, ConvexClient, type ConvexClientOptions } from "convex/browser";
import type { Expand } from "convex/server";

import { safeCallMixin, watcherMixin } from "./lib/mixin";

type ClientOptions = {
	url: string;
	token?: string;
	secret?: string;
};

export type HttpClientOptions = Expand<
	Omit<ClientOptions & ConstructorParameters<typeof ConvexHttpClient>[1], "auth">
>;

export type WebsocketClientOptions = Expand<
	ClientOptions &
		ConvexClientOptions & {
			refreshToken?: () => Promise<string>;
		}
>;

export function createHttpClient<T extends HttpClientOptions>({
	url,
	token,
	secret,
	...options
}: T) {
	const httpClient = safeCallMixin(
		new ConvexHttpClient(url, {
			skipConvexDeploymentUrlCheck: true,
			auth: token,
			...options
		})
	);

	return Object.assign(httpClient, {
		secret: secret as T["secret"],
		asUser: function (userToken: string) {
			return createHttpClient({
				...options,
				url,
				token: userToken,
				secret
			});
		}
	});
}

export function createWebsocketClient<T extends WebsocketClientOptions>({
	url,
	token,
	secret,
	refreshToken,
	...options
}: T) {
	const wsClient = watcherMixin(
		safeCallMixin(
			new ConvexClient(url, {
				skipConvexDeploymentUrlCheck: true,
				authRefreshTokenLeewaySeconds: 15,
				...options
			})
		)
	);

	if (token) {
		wsClient.setAuth(async (forceRefreshToken) => {
			if (forceRefreshToken && refreshToken) {
				token = await refreshToken();
			}

			return token;
		});
	}

	return Object.assign(wsClient, {
		secret: secret as T["secret"],
		asUser: function (userToken: string) {
			return createWebsocketClient({
				...options,
				url,
				token: userToken,
				secret
			});
		}
	});
}
