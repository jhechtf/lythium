import { forwardToApi } from '#lib/server/apiProxy.ts';
import { dev } from '$app/env';
import { API_URL } from '$app/env/private';
import type { RequestHandler } from './$types';

/**
 * `{ strategy, granularity?, regenerate? }`: a preview of generated groups
 * (`POST …/groups/generate`). Nothing is saved; accepting it is `PUT …/groups`.
 */
export const POST: RequestHandler = (event) =>
  forwardToApi(event, {
    method: 'POST',
    path: '/groups/generate',
    failure: 'Could not generate review groups',
    apiUrl: API_URL,
    secure: !dev,
  });
