import type { Page } from "@playwright/test";

type Credentials = { email: string; password: string };

export const publicOrigin = () => new URL(process.env.BASE_URL!).origin;
export const resolveGraphqlUrl = () => new URL("/graphql", publicOrigin()).href;
export const resolveAuthenticationUrl = (path: string) => new URL(`/api/auth/${path}`, publicOrigin()).href;

/** Playwright's page request context shares the browser's native HTTP-only cookies. */
export async function loginViaApi(page: Page, credentials: Credentials): Promise<void> {
  const response = await page.request.post(resolveAuthenticationUrl("sign-in/email"), {
    headers: { origin: publicOrigin() },
    data: credentials,
  });
  if (!response.ok()) throw new Error(`Native sign-in failed: ${response.status()}`);
  await page.goto("/");
}
