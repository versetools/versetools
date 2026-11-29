import { type GenericDataModel, type HttpRouter } from "convex/server";
import { type GenericHaywireId, type IsClass } from "haywire";

import type { ConvexRouter } from "./ConvexRouter";
import { genericArgsId, genericCtxId, httpRequestId } from "./ids";
import { createHttpRegistration } from "./registration";
import type {
	DefaultHttpRouteHandler,
	HttpDependencyIdsObject,
	HttpRouteBuilderOptions,
	RunnerHttpRouteHandler
} from "./types";
import { genericRunnerServiceId } from "../../config/ids/commands";
import type { HaywireDependencyIdTypes, IdOrClassToHaywireIds } from "../../haywire-types";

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
			runnerId: genericRunnerServiceId,
			ctxId: genericCtxId,
			argsId: genericArgsId
		} as unknown as HttpDependencyIdsObject<DataModel>);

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

	withHandler(handler: (...deps: HaywireDependencyIdTypes<DependencyIds>) => Response) {
		createHttpRegistration({
			http: this.http,
			router: this.router,
			dependencyIds: this.dependencyIds,
			handler,
			options: this.options
		});
	}
}
