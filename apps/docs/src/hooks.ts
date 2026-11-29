import type { Reroute } from "@sveltejs/kit";

import { dev } from "$app/env";

export const reroute: Reroute = ({ url }) => {
	if (!dev && url.hostname === "docs.scorgportal.com") {
		return `/scorgportal` + url.pathname;
	}

	return url.pathname;
};
