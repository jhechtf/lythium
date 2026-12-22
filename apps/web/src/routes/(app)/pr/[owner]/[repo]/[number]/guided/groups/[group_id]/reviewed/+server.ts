import { forwardToApi } from '#lib/server/apiProxy.ts';
import { dev } from '$app/env';
import { API_URL } from '$app/env/private';
import type { RequestHandler } from './$types';

/** `{ reviewed }`: the reviewer's mark on one group (`PUT …/groups/:id/reviewed`). */
export const PUT: RequestHandler = (event) =>
  forwardToApi(event, {
    method: 'PUT',
    path: `/groups/${encodeURIComponent(event.params.group_id)}/reviewed`,
    failure: 'Could not save the review mark',
    apiUrl: API_URL,
    secure: !dev,
  });
