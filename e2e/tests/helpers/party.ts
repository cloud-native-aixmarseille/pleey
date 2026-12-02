import type { APIRequestContext } from "@playwright/test";

type PartySummary = {
  partyId: string;
  gameId: string;
  pin: string;
  status: string;
  role: "HOST" | "PLAYER";
  createdAt: string;
};

type GraphqlResponse<TData> = {
  data?: TData;
  errors?: Array<{ message?: string }>;
};

const DEFAULT_SEEDED_GAME_ID = "01974c4e-3e24-7c39-ae9f-5e0b8f7b2c34";

function resolveGraphqlUrl(): string {
  const apiBaseUrl = (process.env.API_BASE_URL ?? "").replace(/\/+$/, "");

  return apiBaseUrl.endsWith("/graphql") ? apiBaseUrl : `${apiBaseUrl.replace(/\/api$/, "")}/graphql`;
}

export async function executeGraphql<TData>(
  request: APIRequestContext,
  accessToken: string,
  query: string,
  variables?: Record<string, unknown>,
): Promise<TData> {
  const response = await request.post(resolveGraphqlUrl(), {
    headers: {
      authorization: `Bearer ${accessToken}`,
      "apollo-require-preflight": "true",
      "Content-Type": "application/json",
    },
    data: {
      query,
      variables,
    },
  });

  if (!response.ok()) {
    throw new Error(`GraphQL request failed: ${response.status()} ${response.statusText()} ${await response.text()}`);
  }

  const payload = (await response.json()) as GraphqlResponse<TData>;

  if (payload.errors?.length) {
    throw new Error(payload.errors[0]?.message || "Unknown GraphQL error.");
  }

  if (!payload.data) {
    throw new Error("GraphQL response did not contain any data.");
  }

  return payload.data;
}

export async function ensureHostParty(request: APIRequestContext, accessToken: string): Promise<PartySummary> {
  const { listParties } = await executeGraphql<{ listParties: { items: PartySummary[] } }>(
    request,
    accessToken,
    `query { listParties { items { partyId gameId pin status role createdAt } } }`,
  );
  const party = listParties.items.find((item) => item.pin === "123456" && item.gameId === DEFAULT_SEEDED_GAME_ID);
  if (!party) throw new Error("The isolated seeded host party is missing.");
  return party;
}
