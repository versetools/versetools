import { useConvexClient } from "convex-svelte";

import { safeCallMixin } from "../lib/mixin";

export function useConvex() {
	const client = useConvexClient();
	return safeCallMixin(client);
}
