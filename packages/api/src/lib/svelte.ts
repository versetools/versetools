export {
	useVersetoolsClient,
	setupVersetools,
	useVersetoolsQuery,
	useVersetoolsMutation,
	useVersetoolsAction,
	setVersetoolsConvexClientContext
} from "./client.svelte.js";
export {
	getVersetoolsClient as getConvexClient,
	disconnectVersetools as closeConvex,
	onVersetoolsDisconnect
} from "./internal/singleton.js";
