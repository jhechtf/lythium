import { forwardToApi } from '#lib/server/apiProxy.ts';
import { dev } from '$app/env';
import { API_URL } from '$app/env/private';
import type { RequestHandler } from './$types';

/** The reviewer's own progress at the PR's head (`GET …/progress`). */
export const GET: RequestHandler = (event) =>
  forwardToApi(event, {
    method: 'GET',
    path: '/progress',
    failure: 'Could not load your review progress',
    apiUrl: API_URL,
    secure: !dev,
  });
