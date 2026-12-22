import { forwardToApi } from '#lib/server/apiProxy.ts';
import { contextQuery } from '#lib/server/contextQuery.ts';
import { dev } from '$app/env';
import { API_URL } from '$app/env/private';
import type { RequestHandler } from './$types';

/** Reads one unchanged file at the PR head, for context (`GET …/context/file`). */
export const GET: RequestHandler = (event) =>
  forwardToApi(event, {
    method: 'GET',
    path: `/context/file?${contextQuery(event.url)}`,
    failure: 'Could not load this file',
    apiUrl: API_URL,
    secure: !dev,
  });
