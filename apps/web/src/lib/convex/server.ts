import type { RequestEvent } from "@sveltejs/kit";
import { createSveltekitHttpClient } from "@versetools/convex-client/sveltekit";

import { env } from "$env/dynamic/private";
import { PUBLIC_CONVEX_URL } from "$env/static/public";

const JWT_HEADER_NAME = "x-convex-jwt";

export function getToken(event: RequestEvent) {
	return event.request.headers.get(JWT_HEADER_NAME);
}

export const db = createSveltekitHttpClient({
	url: PUBLIC_CONVEX_URL,
	secret: env.CONVEX_SECRET
});
