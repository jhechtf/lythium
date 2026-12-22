import { forwardToApi } from '#lib/server/apiProxy.ts';
import { contextQuery } from '#lib/server/contextQuery.ts';
import { dev } from '$app/env';
import { API_URL } from '$app/env/private';
import type { RequestHandler } from './$types';

/** Lists one folder at the PR head, for context (`GET …/context/tree`). */
export const GET: RequestHandler = (event) =>
  forwardToApi(event, {
    method: 'GET',
    path: `/context/tree?${contextQuery(event.url)}`,
    failure: 'Could not list this folder',
    apiUrl: API_URL,
    secure: !dev,
  });
