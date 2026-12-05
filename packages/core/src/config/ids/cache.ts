import { identifier } from "haywire";

import type { ActionCacheApi } from "../../services/cache/ActionCache";

export const actionCacheApiId = identifier<ActionCacheApi>().named("actionCacheApi");
