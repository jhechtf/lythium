import { forwardToApi } from '#lib/server/apiProxy.ts';
import { dev } from '$app/env';
import { API_URL } from '$app/env/private';
import type { RequestHandler } from './$types';

const path = (id: string) => `/review-comments/${encodeURIComponent(id)}`;

/** Edits one of the reviewer's own comments (`PATCH …/review-comments/:id`). */
export const PATCH: RequestHandler = (event) =>
  forwardToApi(event, {
    method: 'PATCH',
    path: path(event.params.comment_id),
    failure: 'Could not save the comment',
    apiUrl: API_URL,
    secure: !dev,
  });

/** Deletes one of the reviewer's own comments (`DELETE …/review-comments/:id`). */
export const DELETE: RequestHandler = (event) =>
  forwardToApi(event, {
    method: 'DELETE',
    path: path(event.params.comment_id),
    failure: 'Could not delete the comment',
    apiUrl: API_URL,
    secure: !dev,
  });
