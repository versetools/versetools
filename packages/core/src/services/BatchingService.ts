import type {
	DocumentByInfo,
	FunctionReference,
	GenericDataModel,
	GenericIndexFields,
	GenericTableInfo,
	Indexes,
	IndexNames,
	Query,
	QueryInitializer,
	TableNamesInDataModel
} from "convex/server";
import { v, type GenericId, type Infer } from "convex/values";
import { asyncMap } from "convex-helpers";

import { assert } from "../errors";
import {
	isSchedulerCtx,
	vAnyId,
	vDocReference,
	type GenericDocReference,
	type GenericCtx
} from "../helpers";
import type { ConvexRouter } from "../routers";

export const DELETION_BATCH_SIZE = 1024;

export const vRefsBatch = {
	refs: v.array(vDocReference)
};

export const vRowsBatch = {
	tableName: v.string(),
	ids: v.array(vAnyId)
};

const vIndexRangeArg = v.object({
	fieldName: v.string(),
	value: v.any()
});

export const vIndex = {
	tableName: v.string(),
	indexName: v.string(),
	indexRange: v.array(vIndexRangeArg)
};

type IndexRangeArg = Infer<typeof vIndexRangeArg>;

type IndexRangeArray<
	TableInfo extends GenericTableInfo,
	IndexFields extends GenericIndexFields,
	_IndexRange extends [...IndexRangeArg[]] = []
> = IndexFields extends [
	infer Field extends Extract<keyof DocumentByInfo<TableInfo>, string>,
	...infer Rest extends GenericIndexFields
]
	? | _IndexRange
		| (Rest extends []
				? never
				: IndexRangeArray<
						TableInfo,
						Rest,
						[
							..._IndexRange,
							{ fieldName: Field; value: NonNullable<DocumentByInfo<TableInfo>[Field]> }
						]
					>)
	: IndexRangeArg[];

export type BatchingApi = {
	batchDeleteRefs: FunctionReference<
		"mutation",
		"internal",
		{
			refs: GenericDocReference<any>[];
		},
		null
	>;
	batchDeleteRows: FunctionReference<
		"mutation",
		"internal",
		{
			tableName: string;
			ids: GenericId<any>[];
		},
		null
	>;
	batchDeleteTableByIndex: FunctionReference<
		"mutation",
		"internal",
		{
			tableName: string;
			indexName: string;
			indexRange: { fieldName: string; value: unknown }[];
		},
		null
	>;
};

export class BatchingService<DataModel extends GenericDataModel> {
	public static createRoutes(router: ConvexRouter<any, any>) {
		const batchDeleteRefs = router
			.internalMutation({
				args: vRefsBatch
			})
			.withDependencies(({ ctxId, argsId }) => [ctxId, argsId, BatchingService<GenericDataModel>])
			.withHandler(async (ctx, args, batching): Promise<void> => {
				const batch = args.refs.slice(0, DELETION_BATCH_SIZE);
				const remaining = args.refs.slice(DELETION_BATCH_SIZE);
				if (remaining.length) {
					await batching.batchDeleteRefs(remaining);
				}

				await asyncMap(batch, async (ref) => {
					if (!(await ctx.db.get(ref._tableName, ref._id))) return;
					await ctx.db.delete(ref._tableName, ref._id);
				});
			});

		const batchDeleteRows = router
			.internalMutation({
				args: vRowsBatch
			})
			.withDependencies(({ ctxId, argsId }) => [ctxId, argsId, BatchingService<GenericDataModel>])
			.withHandler(async (ctx, args, batching): Promise<void> => {
				const batch = args.ids.slice(0, DELETION_BATCH_SIZE);
				const remaining = args.ids.slice(DELETION_BATCH_SIZE);
				if (remaining.length) {
					await batching.batchDeleteRows(args.tableName, remaining);
				}

				await asyncMap(batch, async (id) => {
					if (!(await ctx.db.get(args.tableName, id))) return;
					await ctx.db.delete(args.tableName, id);
				});
			});

		const batchDeleteTableByIndex = router
			.internalMutation({
				args: vIndex
			})
			.withDependencies(({ ctxId, argsId }) => [ctxId, argsId, BatchingService<GenericDataModel>])
			.withHandler(async (ctx, args, batching): Promise<void> => {
				let query: Query<any> | QueryInitializer<any> = ctx.db.query(args.tableName);
				if (args.indexRange.length) {
					query = (query as QueryInitializer<any>).withIndex(args.indexName, (q) => {
						for (const { fieldName, value } of args.indexRange) {
							(q as any) = q.eq(fieldName, value);
						}
						return q;
					});
				}

				const batch: { _id: GenericId<any> }[] = await query.take(DELETION_BATCH_SIZE);
				if (batch.length >= DELETION_BATCH_SIZE) {
					await batching.batchDeleteTableByIndex(args.tableName, args.indexName, args.indexRange);
				}

				await asyncMap(batch, async (row) => {
					if (!(await ctx.db.get(args.tableName, row._id))) return;
					await ctx.db.delete(args.tableName, row._id);
				});
			});

		return {
			batchDeleteRefs,
			batchDeleteRows,
			batchDeleteTableByIndex
		};
	}

	constructor(
		private readonly ctx: GenericCtx<any>,
		private readonly api: BatchingApi
	) {}

	public batchDeleteRefs(refs: GenericDocReference<TableNamesInDataModel<DataModel>>[]) {
		assert(isSchedulerCtx(this.ctx), "Expected context with scheduler");

		return this.ctx.scheduler.runAfter(0, this.api.batchDeleteRefs, {
			refs
		});
	}

	public batchDeleteRows<TableName extends TableNamesInDataModel<DataModel>>(
		tableName: TableName,
		ids: GenericId<TableName>[]
	) {
		assert(isSchedulerCtx(this.ctx), "Expected context with scheduler");

		return this.ctx.scheduler.runAfter(0, this.api.batchDeleteRows, {
			tableName,
			ids
		});
	}

	public batchDeleteTableByIndex<
		TableName extends TableNamesInDataModel<DataModel>,
		IndexName extends Extract<IndexNames<DataModel[TableName]>, string>
	>(
		tableName: TableName,
		indexName: IndexName,
		indexRange: IndexRangeArray<DataModel[TableName], Indexes<DataModel[TableName]>[IndexName]>
	) {
		assert(isSchedulerCtx(this.ctx), "Expected context with scheduler");

		return this.ctx.scheduler.runAfter(0, this.api.batchDeleteTableByIndex, {
			tableName,
			indexName,
			indexRange
		});
	}
}
