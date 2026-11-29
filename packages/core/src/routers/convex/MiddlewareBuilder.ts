import { type GenericDataModel } from "convex/server";
import { type GenericHaywireId, type IsClass } from "haywire";

import type {
	MiddlewareModifyFactory,
	MiddlewareBuilderOptions,
	Middleware,
	DefaultMiddlewareHandler,
	MiddlewareModifyModule,
	ArgsFromConvexValidator,
	ArgsToArgsArray,
	MiddlewareCtx,
	MiddlewareHttpArgsResolver
} from "./types";
import type {
	HaywireDependencyIdTypes,
	HaywireGenericContainerFactory,
	HaywireGenericModule,
	HaywireModuleToContainerFactory,
	IdOrClassToHaywireIds
} from "../../haywire-types";
import type { MaybePromise } from "../../utility-types";

export type { MiddlewareBuilderOptions } from "./types";

export class MiddlewareBuilder<
	DataModel extends GenericDataModel,
	Options extends MiddlewareBuilderOptions,
	InputModule extends HaywireGenericModule,
	Config extends Record<string, any> = Record<string, any>
> {
	constructor(private readonly options: Options) {}

	setConfig<Config extends Record<string, any>>() {
		return new MiddlewareBuilder<DataModel, Options, InputModule, Config>(this.options);
	}

	withHttpArgsResolver(resolver: MiddlewareHttpArgsResolver<Options["args"]>) {
		return new MiddlewareWithoutHandler<
			DataModel,
			Options,
			InputModule,
			InputModule,
			HaywireModuleToContainerFactory<InputModule>,
			Config
		>(this.options, resolver);
	}

	withModule<ModifiedModule extends HaywireGenericModule>(
		fn: MiddlewareModifyModule<DataModel, Options["args"], InputModule, ModifiedModule, Config>
	) {
		return new MiddlewareWithoutHandler<
			DataModel,
			Options,
			InputModule,
			ModifiedModule,
			HaywireModuleToContainerFactory<ModifiedModule>,
			Config
		>(this.options, undefined, fn);
	}

	withFactory<ModifiedFactory extends HaywireGenericContainerFactory>(
		fn: MiddlewareModifyFactory<
			DataModel,
			Options["args"],
			HaywireModuleToContainerFactory<InputModule>,
			ModifiedFactory,
			Config
		>
	) {
		return new MiddlewareWithoutHandler<
			DataModel,
			Options,
			InputModule,
			InputModule,
			ModifiedFactory,
			Config
		>(this.options, undefined, undefined, fn);
	}

	withDependencies<Dependencies extends readonly (GenericHaywireId | IsClass)[]>(
		dependencyIds: [...Dependencies]
	) {
		return new DepsMiddlewareBuilder<
			DataModel,
			Options,
			IdOrClassToHaywireIds<Dependencies>,
			InputModule,
			InputModule,
			HaywireModuleToContainerFactory<InputModule>,
			Config
		>(this.options, dependencyIds as IdOrClassToHaywireIds<Dependencies>);
	}

	withHandler(
		handler: DefaultMiddlewareHandler<DataModel, Options["args"], Config>
	): Middleware<
		DataModel,
		Options["args"],
		InputModule,
		InputModule,
		HaywireModuleToContainerFactory<InputModule>,
		Config
	> {
		return Object.freeze({
			id: this.options.id!,
			args: this.options.args,
			handler
		});
	}
}

class MiddlewareWithoutHandler<
	DataModel extends GenericDataModel,
	Options extends MiddlewareBuilderOptions,
	InputModule extends HaywireGenericModule,
	ModifiedModule extends HaywireGenericModule,
	ModifiedFactory extends HaywireGenericContainerFactory,
	Config extends Record<string, any> = Record<string, any>
> {
	constructor(
		private readonly options: Options,
		private readonly httpArgsResolver?: MiddlewareHttpArgsResolver<Options["args"]>,
		private readonly modifyModule?: MiddlewareModifyModule<
			DataModel,
			Options["args"],
			InputModule,
			ModifiedModule,
			Config
		>,
		private readonly modifyFactory?: MiddlewareModifyFactory<
			DataModel,
			Options["args"],
			HaywireModuleToContainerFactory<ModifiedModule>,
			ModifiedFactory,
			Config
		>
	) {}

	withHttpArgsResolver(resolver: MiddlewareHttpArgsResolver<Options["args"]>) {
		return new MiddlewareWithoutHandler<
			DataModel,
			Options,
			InputModule,
			ModifiedModule,
			ModifiedFactory,
			Config
		>(this.options, resolver, this.modifyModule, this.modifyFactory);
	}

	withModule<T extends HaywireGenericModule>(
		fn: MiddlewareModifyModule<DataModel, Options["args"], InputModule, T, Config>
	) {
		return new MiddlewareWithoutHandler<
			DataModel,
			Options,
			InputModule,
			T,
			ModifiedFactory,
			Config
		>(this.options, this.httpArgsResolver, fn, this.modifyFactory);
	}

	withFactory<T extends HaywireGenericContainerFactory>(
		fn: MiddlewareModifyFactory<
			DataModel,
			Options["args"],
			HaywireModuleToContainerFactory<InputModule>,
			T,
			Config
		>
	) {
		return new MiddlewareWithoutHandler<DataModel, Options, InputModule, ModifiedModule, T, Config>(
			this.options,
			this.httpArgsResolver,
			this.modifyModule,
			fn
		);
	}

	withoutHandler(): Middleware<
		DataModel,
		Options["args"],
		InputModule,
		ModifiedModule,
		ModifiedFactory,
		Config
	> {
		return Object.freeze({
			id: this.options.id!,
			args: this.options.args,
			httpArgsResolver: this.httpArgsResolver,
			modifyModule: this.modifyModule,
			modifyFactory: this.modifyFactory
		});
	}

	withDependencies<Dependencies extends readonly (GenericHaywireId | IsClass)[]>(
		dependencyIds: [...Dependencies]
	) {
		return new DepsMiddlewareBuilder<
			DataModel,
			Options,
			IdOrClassToHaywireIds<Dependencies>,
			InputModule,
			ModifiedModule,
			ModifiedFactory,
			Config
		>(
			this.options,
			dependencyIds as IdOrClassToHaywireIds<Dependencies>,
			this.httpArgsResolver,
			this.modifyModule,
			this.modifyFactory
		);
	}

	withHandler(
		handler: DefaultMiddlewareHandler<DataModel, Options["args"], Config>
	): Middleware<DataModel, Options["args"], InputModule, ModifiedModule, ModifiedFactory, Config> {
		return Object.freeze({
			id: this.options.id!,
			args: this.options.args,
			httpArgsResolver: this.httpArgsResolver,
			modifyModule: this.modifyModule,
			modifyFactory: this.modifyFactory,
			handler
		});
	}
}

class DepsMiddlewareBuilder<
	DataModel extends GenericDataModel,
	Options extends MiddlewareBuilderOptions,
	DependencyIds extends readonly [...GenericHaywireId[]],
	InputModule extends HaywireGenericModule,
	ModifiedModule extends HaywireGenericModule,
	ModifiedFactory extends HaywireGenericContainerFactory,
	Config extends Record<string, any> = Record<string, any>
> {
	constructor(
		private readonly options: Options,
		private readonly dependencyIds: DependencyIds,
		private readonly httpArgsResolver?: MiddlewareHttpArgsResolver<Options["args"]>,
		private readonly modifyModule?: MiddlewareModifyModule<
			DataModel,
			Options["args"],
			InputModule,
			ModifiedModule,
			Config
		>,
		private readonly modifyFactory?: MiddlewareModifyFactory<
			DataModel,
			Options["args"],
			HaywireModuleToContainerFactory<ModifiedModule>,
			ModifiedFactory,
			Config
		>
	) {}

	withHandler(
		handler: (
			ctx: MiddlewareCtx<DataModel, Config>,
			...args: [
				...ArgsToArgsArray<ArgsFromConvexValidator<Options["args"]>>,
				...HaywireDependencyIdTypes<DependencyIds>
			]
		) => MaybePromise<void>
	): Middleware<DataModel, Options["args"], InputModule, ModifiedModule, ModifiedFactory, Config> {
		return Object.freeze({
			id: this.options.id!,
			args: this.options.args,
			httpArgsResolver: this.httpArgsResolver,
			modifyModule: this.modifyModule,
			modifyFactory: this.modifyFactory,
			dependencyIds: this.dependencyIds,
			handler
		});
	}
}
