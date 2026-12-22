import { forwardToApi } from '#lib/server/apiProxy.ts';
import { dev } from '$app/env';
import { API_URL } from '$app/env/private';
import type { RequestHandler } from './$types';

/** Finish Review: submits the reviewer's pending review (`POST …/reviews`). */
export const POST: RequestHandler = (event) =>
  forwardToApi(event, {
    method: 'POST',
    path: '/reviews',
    failure: 'Could not submit the review',
    apiUrl: API_URL,
    secure: !dev,
  });
