# ADR 0044: Share ended party results through host links

- Status: Proposed
- Proposed date: 2026-12-05
- Accepted date: N/A

## Context

[Issue 594](https://github.com/cloud-native-aixmarseille/pleey/issues/594) asked for a dashboard action to share a party's results. It is now part of [issue 586](https://github.com/cloud-native-aixmarseille/pleey/issues/586), which groups reporting, exports and sharing behind a dedicated ADR, called the reporting ADR in this document, and asks whether sharing can ship independently. [ADR 0030](./0030-retain-graphql-for-management.md) and [ADR 0032](./0032-persist-game-commands-and-fence-runtime-ownership.md) defer leaderboard downloads and detailed party reports to that ADR, which is not yet written. This ADR covers host sharing of final results only. Reports, exports and personal sharing by players stay with the reporting ADR.

Current state:

- Standings are not stored. Each participant has one score row per round, parties from the previous release keep their imported score rows, and totals are summed on every read. The final screen ranks players in the browser by total score, then display name compared in the browser's locale, then participant ID, and gives every player a distinct rank, ties included.
- Results are stable once a party ends. Ending a party marks its admitted participants as finished, leave and kick are refused afterwards and never delete anything, and an ended party refuses new players. Each participant row keeps its own display name and avatar seed, also after a guest account is cleaned up. [Pull request 623](https://github.com/cloud-native-aixmarseille/pleey/pull/623) brought this and fixed the behavior reported in [issue 612](https://github.com/cloud-native-aixmarseille/pleey/issues/612).
- A party runs in a realtime room that only its host and its admitted or finished players can attach to, with a session. There is no observer role. Nobody else can read an ended party's standings, on a public or a private party. A private party is one created with a password, and new players must give that password.
- The dashboard loads `listParties`: the 100 most recent parties the user hosted or played in, with status and role but no game title. It only shows the current active, paused or waiting one. Ended parties appear only on the profile page, through `myGameHistory`, which returns the party ID, game title, status and role.
- A global guard requires a session on every HTTP request and GraphQL operation of the application unless the operation is marked anonymous, and refuses it as unauthorized otherwise; Better Auth's own routes sit outside it. Management and profile operations also require a registered account. Today only avatars, theme assets, the captcha, health checks and runtime configuration are marked anonymous, and no query returns a party's player names or scores. The same guard counts every request it lets through or refuses, marked anonymous or not, except health checks: 240 per minute per user with a session, 1,200 per minute per client address without one. There is no share token, no server-side rendering and no Open Graph metadata.

## Decision Drivers

- let the host share final results with people who have no account, starting from the dashboard
- expose no more than the final screen shows the host and players: no per-question answers or live state, and no identifiers beyond those inside avatar URLs
- keep the host in control: the link can be replaced or turned off at any time
- add no infrastructure: no file generation, storage or headless browser
- ship without waiting for the reporting and export decisions

## Considered Options

### Option 1: Share the existing final screen URL

Share `/party/:partyId/final`. No backend work, but only the host and the party's players can open it: everyone else is refused, on public and private parties. It cannot be revoked.

### Option 2: Generate an image of the podium

Good for social posts, but server-side rendering needs an image library or headless browser plus storage, and a downloaded image has no link to update or revoke.

### Option 3: Create a revocable read-only results link

Create a revocable read-only link to a results page backed by a dedicated public query.

### Option 4: Wait for the reporting ADR

This keeps a single decision, but blocks a small feature on export formats and storage choices that sharing does not need. The modernization plans give that ADR no owner, phase or date.

## Decision

Use option 3.

**Who and when.** Only the party's stored host, with a registered account, can create, copy, replace or turn off the link, and only once the party is `ENDED`. Organization roles grant nothing here, as in [ADR 0014](./0014-unify-resource-scoped-permissions.md). Private parties can be shared too. ADR 0014 admits only the host and verified participants to a private party, so this is a deliberate, host-initiated exception: privacy and the password still control who joins, and the link publishes the final standings only. It grants no entry to the party. [ADR 0031](./0031-use-colyseus-for-authoritative-gameplay.md) states that deferring reporting grants no additional live visibility; this link shows nothing while a party runs. The share dialog states that anyone with the link can see the results.

**Entry points.** The dashboard gets a recent parties section listing ended parties from `myGameHistory`, which already returns the party ID, game title, status and role, with a share action only where the role is host. The host's end-of-party screen offers the same action.

**Link.** `/results#<token>`, where the token is 32 random bytes encoded as base64url and stored in a nullable unique column on `parties`, added by one database migration for PostgreSQL, the only production engine under [ADR 0043](./0043-require-postgresql-for-production-persistence.md). The token sits in the URL fragment, which browsers send neither to the server nor in the `Referer` header, so it stays out of access logs and out of the logs of other sites. A party has at most one link: creating a new one replaces the previous one, and turning sharing off clears it. The token is stored unhashed so the host can copy the link again; it only grants read access to results the host chose to publish. Links do not expire: results are final, the host can turn the link off, and a link posted publicly should keep working.

**Content.** A dedicated projection, declared as a public action under ADR 0014: the game title, then each listed participant's rank, display name, avatar and total score. It is the first way to read a party's names and scores without hosting or playing in it. It shows the full standings, not a top three. Names are the ones captured for the party, so a later rename does not change them. The party's captured content does not include the game title, so the title is read live from the game and a later rename shows.

Listed participants are the finished players and the players who left, with the score they had. Kicked players are not listed: kicking is the host's moderation tool, and a public page should not republish a name the host removed. The final screen lists kicked players too, so the two lists differ for them.

The server orders by total score, then display name with one fixed collation, then participant ID, and gives distinct ranks; the page renders that order as given. The final screen compares names in the viewer's locale, so two players tied on score can swap places between the two views.

The only identifiers are those inside avatar URLs. A registered player with an avatar has `/api/avatars/users/<user ID>?v=<avatar media ID>`. Every other player has `/api/avatars/guests/preview/<avatar seed>`: the web client sends a random seed when a guest joins, and the server falls back to the player's user ID when none is sent. None of these is a credential. There is no PIN, host identity, organization, project, answer, correct-answer count or per-question outcome. No player's selections are exposed, in line with the rule ADR 0032 keeps for reports.

**Transport.** A GraphQL query, `sharedPartyResults(token)`, marked anonymous under the global guard. Unknown, replaced and turned-off tokens all return the same not-found error, and so does a party marked deleted, which every existing party read already ignores. Host-only operations, behind the registered-account guard, create, replace, turn off and read back the link; the token stays out of every existing party projection and out of the realtime room state. The page is a public frontend route built on the podium and standings components, changed to take an already ranked list: today they require live fields (participant ID, current-player and live flags, previous totals and correct-answer counts) and sort the list themselves. The page reads the token from the fragment and sends it in the body of a POST request, never in a URL. The route itself, `/results`, is the same for every link and shows nothing without a token, so it needs no `noindex` or referrer header and no change to the nginx configuration. The global request limit covers the query like any other operation, and no further throttling is added: a 256-bit token cannot be guessed, and each query reads one party, bounded by its player count.

## Consequences

### Positive

- Sharing ships independently of the reporting ADR, with one column, one migration, one anonymous query and host operations to manage the link.
- It works on every installation: no file is generated or stored.
- When the host posts the link, players see their final rank without an account, guests included.

### Negative

- Anyone holding the link can read names and scores that today only the host and the party's players can read. Turning it off does not recall copies or screenshots.
- Display names reach people outside the room without each player's consent; the share dialog warning is the only safeguard.
- Avatars use the public avatar endpoints, whose URLs carry user IDs, avatar media IDs or avatar seeds.
- Social networks show the application's generic title and description, not a podium preview, because the frontend is a static SPA.
- The token stays in the browser history of anyone who opens the link.
- The shared list leaves out kicked players, which the final screen still shows.
- The game title is read live, so a later rename of the game changes what an old link shows.

### Follow-Up

- Per-link social previews (Open Graph metadata or a generated image) belong to the reporting ADR.
- Personal result sharing for players, including guests, belongs to the reporting ADR.
- Leaderboard download for hosts belongs to the reporting ADR.
- The preview-link proposal in [pull request 556](https://github.com/cloud-native-aixmarseille/pleey/pull/556) also carries its token in the URL fragment, but stores only a SHA-256 digest in a separate game-owned record, returns the URL only when a link is created or replaced, and expires links after seven days. This ADR uses a readable column on `parties` and no expiry; if 556 settles a shared link model, align this one with it.
- The implementation covers host-only creation with a registered account, refusal before `ENDED`, replacement and turn-off invalidating the previous token, the token absent from existing projections and room state, identical not-found responses, a request with no session and one with a guest session both served, the projection contents (no answers, no identifiers outside avatar URLs), kicked players absent and players who left present, the ordering rule and distinct ranks, private parties, deleted parties, guests whose account was cleaned up, the token never appearing in a request URL, both entry points, accessibility, and English and French copy. Record executed checks with the implementation result.
