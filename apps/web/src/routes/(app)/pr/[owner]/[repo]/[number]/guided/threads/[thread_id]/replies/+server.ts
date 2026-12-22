import { forwardToApi } from '#lib/server/apiProxy.ts';
import { dev } from '$app/env';
import { API_URL } from '$app/env/private';
import type { RequestHandler } from './$types';

/** A reply, held in the reviewer's pending review (`POST …/review-threads/:id/replies`). */
export const POST: RequestHandler = (event) =>
  forwardToApi(event, {
    method: 'POST',
    path: `/review-threads/${encodeURIComponent(event.params.thread_id)}/replies`,
    failure: 'Could not save the reply',
    apiUrl: API_URL,
    secure: !dev,
  });
