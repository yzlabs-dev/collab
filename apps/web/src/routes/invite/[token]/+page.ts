import type { InviteCheckDto } from '@collab/shared';

export const load = async ({
  params,
  fetch,
  url,
}: {
  params: { token: string };
  fetch: typeof globalThis.fetch;
  url: URL;
}) => {
  const response = await fetch(`/api/v1/auth/invites/${encodeURIComponent(params.token)}`, {
    headers: { 'x-requested-with': 'collab' },
  });
  const error = url.searchParams.get('error');
  if (!response.ok) {
    return {
      token: params.token,
      valid: false as const,
      maskedEmail: null,
      invitedByName: null,
      error,
    };
  }
  const body = (await response.json()) as InviteCheckDto;
  return {
    token: params.token,
    valid: body.valid,
    maskedEmail: body.maskedEmail ?? null,
    invitedByName: body.invitedByName ?? null,
    error,
  };
};
