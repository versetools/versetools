import { type GenericActionCtx, type GenericDataModel, type HttpRouter } from "convex/server";
import { type GenericHaywireId, type IsClass } from "haywire";

import type { ConvexRouter } from "./ConvexRouter";
import { genericCtxId, httpRequestId, type CtxId, type RunnerId } from "./ids";
import { createHttpRegistration } from "./registration";
import type {
	DefaultHttpRouteHandler,
	HttpDependencyIdsObject,
	HttpRouteBuilderOptions,
	RunnerHttpRouteHandler
} from "./types";
import { genericRunnerServiceId } from "../../config/ids/commands";
import type { HaywireDependencyIdTypes, IdOrClassToHaywireIds } from "../../haywire-types";
import type { MaybePromise } from "../../utility-types";

export type { HttpRouteBuilderOptions } from "./types";

export class HttpRouteBuilder<
	DataModel extends GenericDataModel,
	Router extends ConvexRouter<DataModel, any, any>,
	Options extends HttpRouteBuilderOptions<any>
> {
	constructor(
		private readonly http: HttpRouter,
		private readonly router: Router,
		private readonly options: Options
	) {}

	withDependencies<Dependencies extends readonly (GenericHaywireId | IsClass)[]>(
		dependencyIdsSupplier: (ids: HttpDependencyIdsObject<DataModel>) => [...Dependencies]
	) {
		const dependencyIds = dependencyIdsSupplier({
			runnerId: genericRunnerServiceId as unknown as RunnerId<DataModel>,
			ctxId: genericCtxId as unknown as CtxId<GenericActionCtx<DataModel>>,
			requestId: httpRequestId
		});

		return new DepsHttpRouteBuilder<
			DataModel,
			Router,
			Options,
			IdOrClassToHaywireIds<Dependencies>
		>(this.http, this.router, this.options, dependencyIds as IdOrClassToHaywireIds<Dependencies>);
	}

	withHandler(handler: DefaultHttpRouteHandler<DataModel>) {
		createHttpRegistration({
			http: this.http,
			router: this.router,
			dependencyIds: [genericCtxId, httpRequestId],
			handler,
			options: this.options
		});
	}

	withRunnerHandler(handler: RunnerHttpRouteHandler<DataModel>) {
		createHttpRegistration({
			http: this.http,
			router: this.router,
			dependencyIds: [genericRunnerServiceId, httpRequestId],
			handler,
			options: this.options
		});
	}
}

class DepsHttpRouteBuilder<
	DataModel extends GenericDataModel,
	Router extends ConvexRouter<DataModel, any, any>,
	Options extends HttpRouteBuilderOptions<any>,
	DependencyIds extends readonly [...GenericHaywireId[]]
> {
	constructor(
		private readonly http: HttpRouter,
		private readonly router: Router,
		private readonly options: Options,
		private readonly dependencyIds: DependencyIds
	) {}

	withHandler(
		handler: (...deps: HaywireDependencyIdTypes<DependencyIds>) => MaybePromise<Response>
	) {
		createHttpRegistration({
			http: this.http,
			router: this.router,
			dependencyIds: this.dependencyIds,
			handler,
			options: this.options
		});
	}
}
