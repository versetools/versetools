import * as z from "zod/v4";

import { vEnum } from "../_internal/helpers.js";

export enum LocationPropertyType {
	Amenity = "amenity"
}

export const LocationPropertyTypeSchema = z.enum(LocationPropertyType);
export const vLocationPropertyType = vEnum(LocationPropertyType);
