import { forwardToApi } from '#lib/server/apiProxy.ts';
import { dev } from '$app/env';
import { API_URL } from '$app/env/private';
import type { RequestHandler } from './$types';

/** Review threads by file, with the reviewer's pending comments (`GET …/review-comments`). */
export const GET: RequestHandler = (event) =>
  forwardToApi(event, {
    method: 'GET',
    path: '/review-comments',
    failure: 'Could not load the review comments',
    apiUrl: API_URL,
    secure: !dev,
  });

/** A new thread, held in the reviewer's pending review (`POST …/review-comments`). */
export const POST: RequestHandler = (event) =>
  forwardToApi(event, {
    method: 'POST',
    path: '/review-comments',
    failure: 'Could not save the comment',
    apiUrl: API_URL,
    secure: !dev,
  });
