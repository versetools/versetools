import { v, type VLiteral } from "convex/values";

export type Enum<E, Value extends number | string = number | string> = Record<keyof E, Value> & {
	[k: number]: string;
};

export function vEnum<TType extends Enum<TType>>(enumx: TType) {
	return v.union<VLiteral<TType[keyof TType]>[]>(
		...Object.values(enumx)
			.filter((value) => typeof value === "string")
			.map((value) => v.literal(value as TType[keyof TType]))
	);
}
