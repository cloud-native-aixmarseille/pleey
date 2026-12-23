import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HttpRuntimeFixture } from '../test-utils/fixtures/integration/http-runtime.fixture.js';

describe('HTTP runtime composition', () => {
  const fixture = new HttpRuntimeFixture();
  // Native database/queue migrations and Nest startup have their own bounded hook budget.
  // Keep the HTTP assertions within the normal test timeout.
  beforeAll(async () => {
    await fixture.open(process.env.PLEEY_TEST_DATABASE_URL);
  });
  afterAll(() => fixture.close());
  it('serves a minimal installation with native identity, workspace provisioning and protected GraphQL', async () => {
    // Arrange - production composition with the real database and queue, no optional service.
    const server = fixture.application.getHttpServer();
    const api = request.agent(server);
    const origin = fixture.configuration.identity.authentication.publicOrigin;
    // Act + Assert
    const config = await api.get('/api/runtime-config').expect(200);
    expect(config.body.capabilities).toEqual(fixture.capabilities.values);
    expect(config.headers['cache-control']).toBe('no-store');
    await api.get('/ready').expect(200);
    const absent = await api
      .post('/graphql')
      .set('Origin', origin)
      .send({ query: '{ myGameHistory(input: {}) { items { partyId } } }' });
    expect(absent.body.data).toBeNull();
    expect(absent.body.errors).toBeDefined();
    const signup = await api
      .post('/api/auth/sign-up/email')
      .set('Origin', origin)
      .send({
        email: 'registered@example.test',
        password: 'Native-test-password-2026',
        name: 'Registered',
      })
      .expect(200);
    const profile = await api
      .post('/graphql')
      .set('Origin', origin)
      .send({ query: '{ myGameHistory(input: {}) { items { partyId } } }' })
      .expect(200);
    expect(profile.body.errors).toBeUndefined();
    expect(profile.body.data.myGameHistory.items).toEqual([]);
    const session = await api.get('/api/auth/get-session').expect(200);
    expect(session.body.user).toMatchObject({ id: signup.body.user.id, name: 'Registered' });
    const organizations = await fixture.identity.database.query.organizationMembers.findMany();
    expect(organizations).toHaveLength(1);
    expect(organizations[0].userId).toBe(signup.body.user.id);
    const captcha = await api.post('/api/identity/captcha/signup/challenge').set('Origin', origin).send({});
    expect(captcha.status).toBe(403);
    expect(captcha.body).not.toHaveProperty('stack');
    const party = await fixture.privateParty(signup.body.user.id);
    const entry = {
      query: 'query Entry($input: FindPartyEntryInput!) { partyEntry(input: $input) { partyId pin passwordRequired } }',
      variables: { input: { pin: party.pin } },
    };
    const hostEntry = await api.post('/graphql').set('Origin', origin).send(entry).expect(200);
    expect(hostEntry.body.data.partyEntry).toEqual({ partyId: party.id, pin: party.pin, passwordRequired: false });
    await api.post('/api/auth/sign-out').set('Origin', origin).send({}).expect(200);
    const signedOut = await api
      .post('/graphql')
      .set('Origin', origin)
      .send({ query: '{ myGameHistory(input: {}) { items { partyId } } }' });
    expect(signedOut.body.data).toBeNull();
    const guest = await api.post('/api/auth/sign-in/anonymous').set('Origin', origin).send({}).expect(200);
    const privateEntry = await api.post('/graphql').set('Origin', origin).send(entry).expect(200);
    expect(privateEntry.body.data.partyEntry).toEqual({ partyId: party.id, pin: party.pin, passwordRequired: true });
    const invalidEntry = await api
      .post('/graphql')
      .set('Origin', origin)
      .send({ ...entry, variables: { input: { pin: '123' } } })
      .expect(200);
    expect(invalidEntry.body.data).toBeNull();
    await fixture.admitForEntry(party.id, guest.body.user.id);
    const admittedEntry = await api.post('/graphql').set('Origin', origin).send(entry).expect(200);
    expect(admittedEntry.body.data.partyEntry.passwordRequired).toBe(false);
    await fixture.exhaustEntryAllowance(guest.body.user.id);
    const limitedEntry = await api.post('/graphql').set('Origin', origin).send(entry).expect(200);
    expect(limitedEntry.body.data).toBeNull();
    expect(Number(limitedEntry.headers['retry-after'])).toBeGreaterThan(0);
  });
});
