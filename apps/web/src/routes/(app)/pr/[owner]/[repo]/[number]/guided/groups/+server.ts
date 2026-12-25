import { forwardToApi } from '#lib/server/apiProxy.ts';
import { dev } from '$app/env';
import { API_URL } from '$app/env/private';
import type { RequestHandler } from './$types';

const options = { apiUrl: API_URL, secure: !dev, path: '/groups' };

/** The PR's review groups and unassigned files (`GET …/groups`). */
export const GET: RequestHandler = (event) =>
  forwardToApi(event, {
    ...options,
    method: 'GET',
    failure: 'Could not load the review groups',
  });

/** `{ name, description?, files? }`: a new group, last in order (`POST …/groups`). */
export const POST: RequestHandler = (event) =>
  forwardToApi(event, {
    ...options,
    method: 'POST',
    failure: 'Could not create the review group',
  });

/**
 * `{ groups, source }`: replaces every group, in order (`PUT …/groups`).
 * Accepting a guided preview sends `source: 'ai'`.
 */
export const PUT: RequestHandler = (event) =>
  forwardToApi(event, {
    ...options,
    method: 'PUT',
    failure: 'Could not save the review groups',
  });
