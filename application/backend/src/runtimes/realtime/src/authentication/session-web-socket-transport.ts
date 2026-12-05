import type { IncomingMessage } from 'node:http';
import { type Client, ServerError } from '@colyseus/core';
import { type TransportOptions, WebSocketTransport } from '@colyseus/ws-transport';
import { type RealtimeIdentity, RealtimeSessionAuthentication } from './realtime-session-authentication.js';

/** Supplies the current physical connection's identity even on native reconnection. */
export class SessionWebSocketTransport extends WebSocketTransport {
  private readonly identities = new WeakMap<object, RealtimeIdentity>();

  constructor(
    private readonly authentication: RealtimeSessionAuthentication,
    origins: readonly string[],
    options: Omit<TransportOptions, 'beforeUpgrade'> = {},
  ) {
    super({
      ...options,
      beforeUpgrade: (request) => {
        if (!origins.includes(request.headers.get('origin') ?? '')) return new Response(null, { status: 403 });
      },
    });
    // The native transport registers an unbound method. Our adapter also needs its instance.
    this.wss.off('connection', this.onConnection);
    this.wss.on('connection', this.onConnection.bind(this));
  }

  identityFor(client: Client): RealtimeIdentity | null {
    return this.identities.get(client.ref) ?? null;
  }

  protected override async onConnection(
    rawClient: Parameters<WebSocketTransport['onConnection']>[0],
    request: IncomingMessage,
  ): Promise<void> {
    try {
      const headers = new Headers();
      if (request.headers.cookie) headers.set('cookie', request.headers.cookie);
      const identity = await this.authentication.authenticate(headers);
      if (!identity || rawClient.readyState !== rawClient.OPEN) {
        rawClient.close(1008, 'SESSION_REQUIRED');
        return;
      }
      this.identities.set(rawClient, identity);
      await super.onConnection(rawClient, request);
    } catch (error) {
      // Native authentication failures must never expose cookie or database details.
      if (error instanceof ServerError && error.code === 429) rawClient.close(1008, 'RATE_LIMITED');
      else rawClient.close(1011, 'SESSION_UNAVAILABLE');
    }
  }
}
