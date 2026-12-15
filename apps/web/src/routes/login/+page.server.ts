import { returnTarget } from '#lib/server/session.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
  const returnTo = returnTarget(url.searchParams.get('redirectTo'));
  return {
    signInHref: `/auth/github/login?redirectTo=${encodeURIComponent(returnTo)}`,
    expired: url.searchParams.get('reason') === 'expired',
  };
};
