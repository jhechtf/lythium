import { describe, expect, it, vi } from 'vitest';
import { fetchApi } from './api-binding.ts';

const apiUrl = 'https://api.internal';

const setup = () => ({
  binding: { fetch: vi.fn(async () => new Response('binding')) },
  fetch: vi.fn(async () => new Response('network')),
});

describe('fetchApi', () => {
  it('sends API requests, headers included, through the binding', async () => {
    const { binding, fetch } = setup();
    const request = new Request(`${apiUrl}/inbox`, {
      headers: { Authorization: 'Bearer t' },
    });
    const res = await fetchApi(request, { apiUrl, binding, fetch });
    expect(await res.text()).toBe('binding');
    expect(binding.fetch).toHaveBeenCalledWith(request);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    'https://github.com/login/oauth/access_token',
    'https://api.internal.evil.test/inbox',
  ])('leaves %s on the network', async (url) => {
    const { binding, fetch } = setup();
    await fetchApi(new Request(url), { apiUrl, binding, fetch });
    expect(fetch).toHaveBeenCalledOnce();
    expect(binding.fetch).not.toHaveBeenCalled();
  });

  it('uses the network when there is no binding', async () => {
    const { fetch } = setup();
    const request = new Request(`${apiUrl}/inbox`);
    await fetchApi(request, { apiUrl, binding: undefined, fetch });
    expect(fetch).toHaveBeenCalledWith(request);
  });
});
