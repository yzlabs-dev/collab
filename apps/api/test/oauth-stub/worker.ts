import { createOAuthStub } from './index';

const stub = await createOAuthStub({
  clientId: 'test-client',
  issuer: 'https://accounts.google.com',
});

/** Worker entry so E2E can run the same stub next to the API (T072). */
export default {
  fetch(request: Request): Response | Promise<Response> {
    return stub.app.fetch(request);
  },
};
