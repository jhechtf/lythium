import { env } from 'cloudflare:workers';
import type { HandleFetch } from '@sveltejs/kit/hooks';
import { Octokit } from 'octokit';
import { fetchApi } from '#lib/server/api-binding.ts';
import { API_URL } from '$app/env/private';

export const handle = async ({ event, resolve }) => {
  const token = event.cookies.get('token');

  const octokit = new Octokit({
    auth: token,
  });

  event.locals.octokit = octokit;

  return resolve(event);
};

export const handleFetch: HandleFetch = ({ request, fetch }) =>
  fetchApi(request, { apiUrl: API_URL, binding: env.API, fetch });
