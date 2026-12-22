import { forwardToApi } from '#lib/server/apiProxy.ts';
import { dev } from '$app/env';
import { API_URL } from '$app/env/private';
import type { RequestHandler } from './$types';

/** The PR's review groups and unassigned files (`GET …/groups`). */
export const GET: RequestHandler = (event) =>
  forwardToApi(event, {
    method: 'GET',
    path: '/groups',
    failure: 'Could not load the review groups',
    apiUrl: API_URL,
    secure: !dev,
  });
