import {
	actionGeneric,
	httpActionGeneric,
	internalActionGeneric,
	internalMutationGeneric,
	internalQueryGeneric,
	mutationGeneric,
	queryGeneric,
	type DefaultFunctionArgs,
	type FunctionType,
	type FunctionVisibility,
	type GenericActionCtx,
	type HttpRouter
} from "convex/server";
import {
	asObjectValidator,
	ConvexError,
	type PropertyValidators,
	type Validator,
	type Value,
	type VObject
} from "convex/values";
import { pick } from "convex-helpers";
import type { Registration } from "convex-helpers/server/customFunctions";
import { zodOutputToConvex, zodToConvexFields } from "convex-helpers/server/zod4";
import { addFieldsToValidator, validate } from "convex-helpers/validators";
import { createContainerFactory, type Container, type GenericHaywireId } from "haywire";
import * as z from "zod/v4";
import * as zCore from "zod/v4/core";

import { buildContainer, resolveDependencies } from "./container";
import type { ConvexRouter } from "./ConvexRouter";
import { unsafeMiddlewarePipeline, unsafeRouterModule } from "./symbols";
import type {
	HttpRouteBuilderOptions,
	Middleware,
	MiddlewareCtx,
	RouteBuilderOptions,
	ZodFields
} from "./types";
import { ServerConfigurationError } from "../../errors";
import type { HaywireGenericModule } from "../../haywire-types";
import type { GenericCtx } from "../../helpers";
import type { MaybePromise } from "../../utility-types";
import type { RequestCustomMetadata } from "../types";

type GenericBuilder<
	Type extends FunctionType,
	Visibility extends FunctionVisibility,
	Args extends DefaultFunctionArgs,
	Output
> = (options: {
	args?: PropertyValidators | Validator<any, "required", any> | void;
	returns?: PropertyValidators | Validator<any, "required", any> | void;
	handler: (ctx: GenericCtx<any>, ...args: any) => Output;
}) => Registration<Type, Visibility, Args, Output>;

type RegistrationParams = {
	router: ConvexRouter<any, any>;
	functionType: FunctionType;
	visibility: FunctionVisibility;
	dependencyIds: readonly GenericHaywireId[];
	handler: (...args: any) => any;
	options: RouteBuilderOptions<any>;
};

type HttpRegistrationParams = {
	http: HttpRouter;
	router: ConvexRouter<any, any>;
	dependencyIds: readonly GenericHaywireId[];
	handler: (...args: any) => MaybePromise<Response>;
	options: HttpRouteBuilderOptions<any>;
};

type MiddlewareWithArgs = { middleware: Middleware<any, any, any, any, any, any>; args: object };
type MiddlewareWithDeps = MiddlewareWithArgs & {
	dependencies: unknown[] | null;
};

function isObjectEmpty(obj: object) {
	for (const prop in obj) {
		if (Object.hasOwn(obj, prop)) {
			return false;
		}
	}

	return true;
}

function createContexts(rawCtx: GenericCtx<any>, extra: Record<string, any>) {
	const ctx = rawCtx as GenericCtx<any> & { customMetadata: RequestCustomMetadata };
	ctx.customMetadata = {};

	const middlewareCtx = {
		...ctx,
		middlewareConfig: extra
	} as MiddlewareCtx<any, any>;

	return { ctx, middlewareCtx };
}

async function createFactoryWithMiddleware(
	containerModule: HaywireGenericModule,
	ctx: MiddlewareCtx<any, any>,
	middlewareWithArgs: MiddlewareWithArgs[]
) {
	for (const { middleware, args: middlewareArgs } of middlewareWithArgs) {
		if (!middleware.modifyModule) continue;

		containerModule = await middleware.modifyModule(containerModule, ctx, middlewareArgs);
	}

	let containerFactory = createContainerFactory(containerModule);
	for (const { middleware, args: middlewareArgs } of middlewareWithArgs) {
		if (!middleware.modifyFactory) continue;

		containerFactory = await middleware.modifyFactory(containerFactory, ctx, middlewareArgs);
	}

	return containerFactory;
}

function resolveMiddlewareWithDeps(
	container: Container<any>,
	middlewareWithArgs: MiddlewareWithArgs[]
) {
	return Promise.all(
		middlewareWithArgs.map(async (entry) => {
			const dependencies = !entry.middleware.dependencyIds
				? null
				: await resolveDependencies(container, entry.middleware.dependencyIds);
			return {
				...entry,
				dependencies
			} as MiddlewareWithDeps;
		})
	);
}

async function runMiddlewarePipeline(
	ctx: MiddlewareCtx<any, any>,
	middlewareWithDeps: MiddlewareWithDeps[]
) {
	for (const { middleware, dependencies, args: middlewareArgs } of middlewareWithDeps) {
		if (!middleware.handler) continue;

		const handlerArgs: any[] = [];
		if (!isObjectEmpty(middleware.args)) {
			handlerArgs.push(middlewareArgs);
		}
		if (dependencies) {
			handlerArgs.push(...dependencies);
		}

		await middleware.handler(ctx, ...handlerArgs);
	}
}

export function createRegistration<
	Type extends FunctionType,
	Visibility extends FunctionVisibility,
	Args extends DefaultFunctionArgs,
	Output
>(params: RegistrationParams) {
	let builder: GenericBuilder<any, any, any, any>;

	switch (params.functionType) {
		case "query":
			builder = params.visibility === "internal" ? internalQueryGeneric : queryGeneric;
			break;
		case "mutation":
			builder = params.visibility === "internal" ? internalMutationGeneric : mutationGeneric;
			break;
		case "action":
			builder = params.visibility === "internal" ? internalActionGeneric : actionGeneric;
			break;
	}

	const { validator, args, returns, skipConvexValidation, ...extra } = params.options;

	let returnsValidator: PropertyValidators | Validator<any, "required", any> | undefined =
		undefined;

	if (returns && !skipConvexValidation) {
		switch (validator) {
			case "zod":
				returnsValidator = zodOutputToConvex(
					returns instanceof zCore.$ZodType ? returns : z.object(returns)
				);
				break;
			default:
				returnsValidator = returns;
		}
	}

	let argsValidator: PropertyValidators | Validator<any, "required", any> | undefined = undefined;

	if (args && !skipConvexValidation) {
		switch (validator) {
			case "zod": {
				let zodValidator = args;
				if (zodValidator instanceof zCore.$ZodType) {
					if (zodValidator instanceof zCore.$ZodObject) {
						zodValidator = zodValidator._zod.def.shape;
					} else {
						throw new Error(
							"Unsupported zod type as args validator: " + (zodValidator as object).constructor.name
						);
					}
				}
				argsValidator = zodToConvexFields(zodValidator as ZodFields);
				break;
			}
			default:
				argsValidator = args;
		}
	}

	const middlewarePipeline = params.router[unsafeMiddlewarePipeline];

	let fullArgsValidator = argsValidator;
	for (const middleware of middlewarePipeline) {
		if (!middleware.args) continue;

		if (!fullArgsValidator) {
			fullArgsValidator = middleware.args;
			continue;
		}

		fullArgsValidator = addFieldsToValidator(
			fullArgsValidator as VObject<any, any, any, string>,
			middleware.args
		);
	}

	if (!args && skipConvexValidation && fullArgsValidator) {
		throw new ServerConfigurationError({
			message: "If you're using middleware with arguments, you cannot skip convex validation."
		});
	}

	return builder({
		args: fullArgsValidator,
		returns: returnsValidator,
		handler: async (rawCtx: GenericCtx<any>, allArgs: any) => {
			const { ctx, middlewareCtx } = createContexts(rawCtx, extra);

			const middlewareWithArgs = middlewarePipeline.map((middleware) => ({
				middleware,
				args: pick(allArgs, Object.keys(middleware.args ?? {}))
			}));

			const containerModule = params.router[unsafeRouterModule] as HaywireGenericModule;
			const containerFactory = await createFactoryWithMiddleware(
				containerModule,
				middlewareCtx,
				middlewareWithArgs
			);

			const rawArgs = pick(allArgs, Object.keys(argsValidator ?? {}));

			let parsedArgs: any = rawArgs;
			if (args) {
				switch (validator) {
					case "zod": {
						const zodValidator = args instanceof zCore.$ZodType ? args : z.object(args);
						const parsed = await z.safeParseAsync(zodValidator, rawArgs);
						if (!parsed.success) {
							throw new ConvexError({
								ZodError: JSON.parse(JSON.stringify(parsed.error.issues, null, 2)) as Value[]
							});
						}
						parsedArgs = parsed.data;
						break;
					}
				}
			}

			const container = buildContainer(containerFactory, {
				ctx,
				args: parsedArgs
			});

			const middlewareWithDeps = await resolveMiddlewareWithDeps(container, middlewareWithArgs);
			const handlerDependencies = await resolveDependencies(container, params.dependencyIds);

			await runMiddlewarePipeline(middlewareCtx, middlewareWithDeps);

			const ret = await params.handler(...handlerDependencies);

			let result = ret;
			if (returns) {
				switch (validator) {
					case "zod": {
						const zodValidator = returns instanceof zCore.$ZodType ? returns : z.object(returns);
						// We don't catch the error here. It's a developer error and we
						// don't want to risk exposing the unexpected value to the client.
						result = await z.parseAsync(zodValidator, ret === undefined ? null : ret);
						break;
					}
				}
			}

			return result;
		}
	}) as Registration<Type, Visibility, Args, Output>;
}

export function createHttpRegistration(params: HttpRegistrationParams) {
	const { pathType, path, prefix: pathPrefix, method: methods, ...extra } = params.options;

	const middlewarePipeline = params.router[unsafeMiddlewarePipeline];
	for (const middleware of middlewarePipeline) {
		if (middleware.args && !middleware.httpArgsResolver) {
			throw new ServerConfigurationError({
				message: "Using middleware with arguments in http action without httpArgsResolver."
			});
		}
	}

	const handler = httpActionGeneric(async (rawCtx: GenericActionCtx<any>, request: Request) => {
		const { ctx, middlewareCtx } = createContexts(rawCtx, extra);

		const middlewareWithArgs = middlewarePipeline.map((middleware) => {
			let args = {};
			if (middleware.args) {
				const validator = asObjectValidator(
					middleware.args as Validator<any, any, any> | PropertyValidators
				);
				args = validate(validator, middleware.httpArgsResolver!(request), {
					throw: true
				});
			}

			return {
				middleware,
				args
			};
		});

		const containerModule = params.router[unsafeRouterModule] as HaywireGenericModule;
		const containerFactory = await createFactoryWithMiddleware(
			containerModule,
			middlewareCtx,
			middlewareWithArgs
		);

		const container = buildContainer(containerFactory, {
			ctx,
			request
		});

		const middlewareWithDeps = await resolveMiddlewareWithDeps(container, middlewareWithArgs);
		const handlerDependencies = await resolveDependencies(container, params.dependencyIds);

		await runMiddlewarePipeline(middlewareCtx, middlewareWithDeps);

		return await params.handler(...handlerDependencies);
	});

	for (const method of Array.isArray(methods) ? methods : [methods]) {
		params.http.route({
			method,
			handler,
			...(pathType === "exact"
				? {
						path
					}
				: {
						pathPrefix
					})
		});
	}
}
