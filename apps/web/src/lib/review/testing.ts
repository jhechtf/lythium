import type { ApiResult } from './guidedApi.ts';

/** Test helper: a guided API call that succeeded with `data`. */
export const ok = <T>(data: T): Promise<ApiResult<T>> =>
  Promise.resolve({ ok: true, data });
