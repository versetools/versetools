import { identifier } from "haywire";

import type { BatchingApi } from "../../services/BatchingService";

export const batchingApiId = identifier<BatchingApi>().named("batchingApi");
