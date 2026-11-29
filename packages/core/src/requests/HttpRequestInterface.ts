export type HttpRequestContract = Omit<RequestInit, "redirect" | "signal" | "window"> & {
	path: string;
};

export interface HttpRequestInterface {
	readonly name: string;
	readonly decodedType: any;

	buildRequest(): HttpRequestContract;
}
