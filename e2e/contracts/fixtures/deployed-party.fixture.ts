import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { Client, MatchMakeError, type Room } from "@colyseus/sdk";
import { type PartyRoomState, waitForPartyState } from "@pleey/backend-realtime/testing";
import {
  PARTY_PROTOCOL_VERSION,
  PartyCommandKind,
  PartyConnectionIntent,
  PartyHostAction,
  PartyLifecycleMessage,
  PartyRoundState,
} from "@pleey/domain/party";

type ConnectedPlayer = { readonly cookie: string; readonly room: Room<unknown, PartyRoomState> };

/** Exercise deployed public APIs and the real proxy without writing fixture rows into business tables. */
export class DeployedPartyFixture {
  readonly rooms: Room<unknown, PartyRoomState>[] = [];
  partyId!: string;
  host!: ConnectedPlayer;
  readonly players: ConnectedPlayer[] = [];
  private account?: { email: string; password: string };

  constructor(readonly origin: string) {}

  private async post(path: string, body: unknown, cookie = "") {
    const response = await fetch(new URL(path, this.origin), {
      method: "POST",
      headers: { origin: this.origin, cookie, "content-type": "application/json", "apollo-require-preflight": "true" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    assert.equal(response.status, 200, `Deployed fixture request failed: ${path}`);
    return response;
  }

  private cookies(response: Response) {
    return response.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
  }

  private async graphql<T>(cookie: string, query: string, variables: object = {}): Promise<T> {
    const { data, errors } = await (await this.post("/graphql", { query, variables }, cookie)).json();
    assert.equal(errors, undefined, "Deployed fixture GraphQL operation failed");
    return data;
  }

  async open({ start = true } = {}) {
    const identity = randomUUID();
    this.account = { email: `handover-${identity}@example.test`, password: randomUUID() };
    const cookie = this.cookies(
      await this.post("/api/auth/sign-up/email", {
        name: `handover_${identity.slice(0, 8)}`,
        ...this.account,
      }),
    );
    const { createOrganization } = await this.graphql<{ createOrganization: { id: string } }>(
      cookie,
      "mutation($name:String!){createOrganization(input:{name:$name}){id}}",
      { name: `Handover qualification ${identity}` },
    );
    const { createProject } = await this.graphql<{ createProject: { id: string } }>(
      cookie,
      'mutation($organization:ID!){createProject(organizationId:$organization,input:{name:"Handover qualification"}){id}}',
      { organization: createOrganization.id },
    );
    const { createQuiz } = await this.graphql<{ createQuiz: { quizId: string; gameId: string } }>(
      cookie,
      'mutation($project:ID!){createQuiz(input:{projectId:$project,title:"Handover qualification"}){quizId gameId}}',
      { project: createProject.id },
    );
    await this.graphql(cookie, "mutation($input:CreateQuizQuestionInput!){createQuizQuestion(input:$input){id}}", {
      input: {
        quizId: createQuiz.quizId,
        questionText: "Keep acknowledged answers through worker movement",
        type: "Multiple",
        timeLimit: 120,
        points: 100,
        answers: [
          { text: "Correct", isCorrect: true },
          { text: "Incorrect", isCorrect: false },
        ],
      },
    });
    const { createParty } = await this.graphql<{ createParty: { partyId: string } }>(
      cookie,
      "mutation($game:ID!){createParty(input:{gameId:$game,settingsOverride:{questionReadingTimeSeconds:0}}){partyId}}",
      { game: createQuiz.gameId },
    );
    this.partyId = createParty.partyId;
    this.host = { cookie, room: await this.join(cookie, PartyConnectionIntent.REATTACH) };
    for (let index = 0; index < 2; index++) {
      const guest = this.cookies(await this.post("/api/auth/sign-in/anonymous", {}));
      this.players.push({ cookie: guest, room: await this.join(guest, PartyConnectionIntent.JOIN) });
    }
    if (start) await this.start();
    return this;
  }

  async start() {
    await this.host.room.request(PartyCommandKind.HOST, {
      commandId: randomUUID(),
      action: PartyHostAction.START,
      roundExecutionId: null,
    });
    await waitForPartyState(this.players[0].room, (state) => state.common?.roundState === PartyRoundState.OPEN);
  }

  async signInHost() {
    assert(this.account);
    const cookie = this.cookies(await this.post("/api/auth/sign-in/email", this.account));
    this.host = { cookie, room: await this.join(cookie, PartyConnectionIntent.REATTACH) };
    return this.host.room;
  }

  async join(cookie: string, intent: PartyConnectionIntent, proof?: string, commandId = randomUUID()) {
    const client = new Client(`${this.origin}/realtime`, { headers: { cookie, origin: this.origin } });
    const input = {
      protocolVersion: PARTY_PROTOCOL_VERSION,
      partyId: this.partyId,
      intent,
      commandId,
      displayName: "Handover player",
      ...(proof ? { reconnectionProof: proof } : {}),
    };
    const deadline = AbortSignal.timeout(5000);
    let room: Room<unknown, PartyRoomState>;
    for (;;) {
      try {
        room = await client.joinOrCreate<PartyRoomState>("party", input);
        break;
      } catch (error) {
        // Activation and handover may still be publishing the native room. Keep one admission command identity.
        if (!(error instanceof MatchMakeError)) throw error;
        if (error.code !== 503 || deadline.aborted)
          throw new Error(`Deployed party admission failed: ${error.message} (${error.code})`, { cause: error });
        await delay(100, undefined, { signal: deadline });
      }
    }
    room.reconnection.enabled = false;
    room.reconnection.maxEnqueuedMessages = 0;
    this.rooms.push(room);
    await waitForPartyState(room, (state) => Boolean(state.common?.partyId));
    return room;
  }

  async ready(room: Room<unknown, PartyRoomState>) {
    await waitForPartyState(room, (state) => state.connections?.get(room.sessionId)?.canControl === true);
    const connection = room.state.connections.get(room.sessionId);
    assert(connection);
    if (room.state.common.handoverOperationId)
      await room.request(PartyLifecycleMessage.READY, {
        operationId: room.state.common.handoverOperationId,
        controllerGeneration: connection.controllerGeneration,
      });
  }

  async close() {
    try {
      if (this.partyId && this.host) {
        const host = await this.reattachHost();
        await host.request(PartyCommandKind.HOST, {
          commandId: randomUUID(),
          action: PartyHostAction.END,
          roundExecutionId: host.state.common.roundExecutionId || null,
        });
      }
    } finally {
      await this.disconnect();
    }
  }

  async reattachHost() {
    const host = this.host.room.connection?.isOpen
      ? this.host.room
      : await this.join(this.host.cookie, PartyConnectionIntent.REATTACH, this.host.room.reconnectionToken);
    this.host = { ...this.host, room: host };
    const control = host.state.connections.get(host.sessionId);
    assert(control);
    if (!control.canControl)
      await host.request(PartyCommandKind.CONTROL, {
        commandId: randomUUID(),
        expectedGeneration: control.controllerGeneration,
      });
    await waitForPartyState(host, (state) => state.connections.get(host.sessionId)?.canControl === true);
    return host;
  }

  async disconnect() {
    await Promise.all(this.rooms.filter((room) => room.connection?.isOpen).map((room) => room.leave()));
  }
}
