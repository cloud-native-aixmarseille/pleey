import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";

// Executed in the existing browser image against the isolated minimal installation.
const load = createRequire("/workspace/application/frontend/package.json");
const { Client } = load("@colyseus/sdk");
const { PARTY_PROTOCOL_VERSION } = load("@pleey/domain/party");
const origin = "https://pleey.test";
const http = "http://pleey-backend-http:3000";
async function post(path, body, cookie = "") {
  const response = await fetch(`${http}${path}`, {
    method: "POST",
    headers: { origin, cookie, "content-type": "application/json", "apollo-require-preflight": "true" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status !== 200) {
    const { code } = await response.json();
    throw new Error(`Fixture request failed: ${path} (${response.status}, ${code ?? "unknown"})`);
  }
  return response;
}
const cookies = (response) =>
  response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
const identity = randomUUID();
const hostCookie = cookies(
  await post("/api/auth/sign-up/email", {
    name: `crash_${identity.slice(0, 8)}`,
    email: `crash-${identity}@example.test`,
    password: randomUUID(),
  }),
);
async function graphql(query, variables = {}) {
  const { data, errors } = await (await post("/graphql", { query, variables }, hostCookie)).json();
  assert.equal(errors, undefined, "Fixture GraphQL request failed");
  return data;
}
const { createOrganization } = await graphql("mutation($name:String!){createOrganization(input:{name:$name}){id}}", {
  name: `Crash qualification ${identity}`,
});
const { createProject } = await graphql(
  'mutation($organization:ID!){createProject(organizationId:$organization,input:{name:"Crash qualification"}){id}}',
  { organization: createOrganization.id },
);
const { createQuiz } = await graphql(
  'mutation($project:ID!){createQuiz(input:{projectId:$project,title:"Crash qualification"}){quizId gameId}}',
  { project: createProject.id },
);
await graphql("mutation($input:CreateQuizQuestionInput!){createQuizQuestion(input:$input){id}}", {
  input: {
    quizId: createQuiz.quizId,
    questionText: "Retain this acknowledged answer after a crash",
    type: "Multiple",
    timeLimit: 120,
    points: 100,
    answers: [
      { text: "Correct", isCorrect: true },
      { text: "Incorrect", isCorrect: false },
    ],
  },
});
const { createParty } = await graphql(
  "mutation($game:ID!){createParty(input:{gameId:$game,settingsOverride:{questionReadingTimeSeconds:0}}){partyId}}",
  { game: createQuiz.gameId },
);
const rooms = [];
async function join(cookie, intent) {
  const client = new Client("ws://pleey-backend-realtime:3001", { headers: { cookie, origin } });
  const room = await client.joinOrCreate("party", {
    protocolVersion: PARTY_PROTOCOL_VERSION,
    partyId: createParty.partyId,
    intent,
    commandId: randomUUID(),
    displayName: `Player ${rooms.length}`,
  });
  room.reconnection.enabled = false;
  room.reconnection.maxEnqueuedMessages = 0;
  rooms.push(room);
  return room;
}
function waitState(room, predicate) {
  if (predicate(room.state)) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      room.onStateChange.remove(onState);
      reject(new Error("CRASH_FIXTURE_STATE_TIMEOUT"));
    }, 10_000);
    function onState(state) {
      if (!predicate(state)) return;
      clearTimeout(timer);
      room.onStateChange.remove(onState);
      resolve();
    }
    room.onStateChange(onState);
  });
}
try {
  const host = await join(hostCookie, "reattach");
  const player = await join(cookies(await post("/api/auth/sign-in/anonymous", {})), "join");
  await join(cookies(await post("/api/auth/sign-in/anonymous", {})), "join");
  await host.request("host", { commandId: randomUUID(), action: "start", roundExecutionId: null });
  await waitState(player, (state) => state.common?.roundState === "OPEN");
  const commandId = randomUUID();
  const roundExecutionId = player.state.common.roundExecutionId;
  const selectedActionId = player.state.common.options.find((option) => option.text === "Correct").id;
  await player.request("answer", { commandId, roundExecutionId, selectedActionId });
  // The second participant has not answered, so this round must still be open when the process dies.
  assert.equal(player.state.common.roundState, "OPEN");
  console.log(JSON.stringify({ partyId: createParty.partyId, roundExecutionId, commandId, selectedActionId }));
} finally {
  await Promise.all(rooms.map((room) => room.leave()));
}
