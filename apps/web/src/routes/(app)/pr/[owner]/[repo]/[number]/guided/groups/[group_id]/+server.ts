import { forwardToApi } from '#lib/server/apiProxy.ts';
import { dev } from '$app/env';
import { API_URL } from '$app/env/private';
import type { RequestHandler } from './$types';

/** Renames, moves or changes the files of one group (`PATCH …/groups/:id`). */
export const PATCH: RequestHandler = (event) =>
  forwardToApi(event, {
    method: 'PATCH',
    path: `/groups/${encodeURIComponent(event.params.group_id)}`,
    failure: 'Could not save the review group',
    apiUrl: API_URL,
    secure: !dev,
  });
