import type { DefaultFunctionArgs, GenericDataModel } from "convex/server";
import { identifier, type HaywireId } from "haywire";

import type { GenericCtx } from "../../helpers";
import type { RunnerService } from "../../services/commands/RunnerService";
import type { RequestCustomMetadata } from "../types";

export type CtxId<Ctx extends GenericCtx<any>> = HaywireId<
	Ctx & { customMetadata: RequestCustomMetadata },
	null,
	null,
	false,
	false,
	false,
	false,
	false
>;

export type RunnerId<DataModel extends GenericDataModel> = HaywireId<
	RunnerService<DataModel>,
	null,
	null,
	false,
	false,
	false,
	false,
	false
>;

export type ArgsId<ArgsObject extends DefaultFunctionArgs = DefaultFunctionArgs> = HaywireId<
	ArgsObject,
	null,
	null,
	false,
	false,
	false,
	false,
	false
>;

export const genericCtxId = identifier<
	GenericCtx<any> & { customMetadata: RequestCustomMetadata }
>().named("convex-ctx");
export const genericArgsId = identifier<object>().named("convex-args");
export const httpRequestId = identifier<Request>().named("convex-httpRequest");
