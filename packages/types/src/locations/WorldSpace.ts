import * as z from "zod/v4";

import { vEnum } from "../_internal/helpers.js";

export enum WorldSpace {
	Galactic = "galactic",
	Solar = "solar",
	Local = "local"
}

export const WorldSpaceSchema = z.enum(WorldSpace);
export const vWorldSpace = vEnum(WorldSpace);
