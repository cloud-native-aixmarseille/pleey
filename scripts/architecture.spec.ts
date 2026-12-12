import { describe, expect, it, onTestFinished } from "vitest";
import { checkBusinessModuleOwnership, checkSchemaOwnership } from "./check-business-module-ownership.mjs";
import { checkBusinessRuleOwnership } from "./check-business-rule-ownership.mjs";
import { checkStaticModuleLoading } from "./check-static-module-loading.mjs";
import { createArchitectureFixture } from "./test-utils/architecture-fixture.ts";

describe("architecture enforcement", () => {
  it("rejects moving business-table writes into runtime adapters", () => {
    // Arrange + Act
    const violations = checkBusinessModuleOwnership(
      "application/backend/src/runtimes/worker/src/infrastructure/consumer.ts",
      "import { questions } from '@pleey/backend-database/schema'; database.update(questions).set({});",
    );
    // Assert
    expect(violations).toEqual(expect.arrayContaining([expect.stringContaining("cannot mutate questions")]));
  });
  it("requires an owner when a new current-schema table is introduced", () => {
    // Arrange + Act
    const violations = checkSchemaOwnership(
      "export const unassigned = pgTable('unassigned', {}); export const questions = pgTable('questions', {});",
    );
    // Assert
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("unassigned");
  });
  it.each([
    [
      "media",
      "import { partyTransfers } from '@pleey/backend-database/schema'; database.select().from(partyTransfers);",
      true,
    ],
    [
      "games",
      "import { workerInstances } from '@pleey/backend-database/schema'; database.update(workerInstances).set({});",
      true,
    ],
    ["media", "database.query.questions.findMany()", true],
    [
      "parties",
      "import { authSessions as sessions } from '@pleey/backend-database/schema'; database.select().from(sessions);",
      true,
    ],
    [
      "parties",
      "import * as schema from '@pleey/backend-database/schema'; database.select().from(schema.identityRetirements);",
      true,
    ],
    ["parties", "database.query.questions.findMany()", true],
    ["parties", "database.query['authSessions'].findMany()", true],
    [
      "parties",
      "import * as schema from '@pleey/backend-database/schema'; const { identityTransfers: work } = schema; database.select().from(work);",
      true,
    ],
    ["parties", "sql.raw('SELECT id FROM prediction_prompts')", true],
    [
      "identity",
      "import { authSessions } from '@pleey/backend-database/schema'; database.select().from(authSessions);",
      false,
    ],
    [
      "parties",
      "import { games } from '@pleey/backend-database/schema'; database.select({ title: games.title }).from(games);",
      false,
    ],
    ["media", "sql`SELECT id FROM questions WHERE id = ${id}`", true],
    ["media", "sql`SELECT reference FROM staged_files WHERE id = ${id}`", false],
    ["identity", "sql.raw('DELETE FROM party_participants WHERE user_id = 1')", true],
    [
      "media",
      "import { questions as target } from '@pleey/backend-database/schema'; database.update(target).set({});",
      true,
    ],
    ["media", "import { questions } from '@pleey/backend-database/schema'; database.select().from(questions);", true],
    [
      "identity",
      "import * as schema from '@pleey/backend-database/schema'; database.delete(schema.partyParticipants);",
      true,
    ],
    [
      "workspaces",
      "import { games } from '@pleey/backend-database/schema'; const target = games; database.update(target);",
      true,
    ],
    [
      "parties",
      "import { identityTransfers as intents } from '@pleey/backend-database/schema'; sql`UPDATE ${intents} SET state = 'failed'`;",
      true,
    ],
    ["identity", "sql`DELETE FROM party_participants WHERE user_id = ${id}`;", true],
    ["games", "import { questions } from '@pleey/backend-database/schema'; database.update(questions).set({});", false],
    ["media", "import { mediaAssets } from '@pleey/backend-database/schema'; database.delete(mediaAssets);", false],
    [
      "workspaces",
      "import { projects } from '@pleey/backend-database/schema'; sql`UPDATE ${projects} SET deleted_at = now()`;",
      false,
    ],
  ])("enforces schema ownership for %s", (owner, source, rejected) => {
    // Arrange + Act
    const violations = checkBusinessModuleOwnership(
      `application/backend/src/modules/${owner}/src/infrastructure/adapter.ts`,
      source,
    );
    // Assert
    expect(violations.length > 0).toBe(rejected);
  });

  it("rejects consumer rules imported into reusable media through a resolved alias", () => {
    // Arrange
    const fixture = createArchitectureFixture();
    onTestFinished(() => fixture.close());
    fixture.write("application/domain/src/game/index.ts", "export const questionLimits = {};");
    fixture.write(
      "tsconfig.architecture.json",
      JSON.stringify({ compilerOptions: { paths: { "question-rules": ["./application/domain/src/game/index.ts"] } } }),
    );
    fixture.write(
      "application/frontend/src/domains/media/limits.ts",
      "import { questionLimits } from 'question-rules'; export const limits = questionLimits;",
    );
    // Act
    const result = fixture.check();
    // Assert
    expect(result.status).not.toBe(0);
    expect(result.stdout + result.stderr).toContain("media-cannot-import-consumer-business");
  });

  it.each([
    ["application/backend/src/modules/parties/src/infrastructure/admission.ts", "class AdmissionPolicy {}", true],
    ["application/upgrade/src/infrastructure/conversion.ts", "export class ConvertFilesUseCase {}", true],
    ["application/frontend/src/infrastructure/drafts.ts", "const value = class DraftRetentionPolicy {};", true],
    ["application/frontend/src/infrastructure/admission.ts", "const AdmissionPolicy = () => true;", true],
    ["application/upgrade/src/infrastructure/conversion.ts", "const ConvertFilesUseCase = class {};", true],
    [
      "application/frontend/src/domains/game/admission.ts",
      "const AdmissionPolicy = function () { return true; };",
      false,
    ],
    ["application/backend/src/modules/parties/src/domain/admission.ts", "export class AdmissionPolicy {}", false],
    ["application/frontend/src/domains/theme/drafts.ts", "export class DraftRetentionPolicy {}", false],
    ["application/upgrade/src/application/convert.ts", "export class ConvertFilesUseCase {}", false],
    ["application/domain/src/game/index.ts", "export class ContentPolicy {}", false],
    [
      "application/backend/src/platform/database/src/mapping.ts",
      "import { PartySettingsPolicy as Mapper } from '@pleey/domain/party';",
      true,
    ],
    [
      "application/backend/src/platform/database/src/mapping.ts",
      "const value = record.questionReadingTimeSeconds <= 30 ? record.questionReadingTimeSeconds : 3;",
      true,
    ],
    [
      "application/backend/src/runtimes/realtime/src/state/mapper.ts",
      "const values = { points: round.scoringExcluded ? 0 : answer.points };",
      true,
    ],
    [
      "application/backend/src/runtimes/realtime/src/state/mapper.ts",
      "const previous = participant.totalScore - answer.points;",
      true,
    ],
    [
      "application/backend/src/runtimes/realtime/src/state/mapper.ts",
      "const { points: awarded } = answer; const previous = 100 - awarded;",
      true,
    ],
    [
      "application/backend/src/runtimes/realtime/src/state/mapper.ts",
      "const values = { points: result.points, excluded: round.scoringExcluded ?? false };",
      false,
    ],
    [
      "application/backend/src/modules/parties/src/domain/projection.ts",
      "const points = round.scoringExcluded ? 0 : answer.points;",
      false,
    ],
    ["application/backend/src/modules/parties/src/infrastructure/reader.ts", "export class DatabaseReader {}", false],
    [
      "application/backend/src/runtimes/http/src/presentation/mapper.ts",
      "const question = { points: row.points, media: row.media }; const media = question.media ? url(question.media) : null;",
      false,
    ],
    ["application/backend/src/runtimes/realtime/src/state/mapper.ts", "state.totalScore += answer.points;", true],
    ["application/backend/src/runtimes/realtime/src/state/mapper.ts", "state.correctStages++;", true],
  ])("enforces declared business owners: %s", (path, source, rejected) => {
    // Arrange + Act
    const violations = checkBusinessRuleOwnership(path, source);
    // Assert
    expect(violations.length > 0).toBe(rejected);
  });
  it("recognizes consumed namespace exports while still reporting unrelated dead exports", () => {
    // Arrange
    const fixture = createArchitectureFixture();
    onTestFinished(() => fixture.close());
    fixture.write("exports-check/relations.ts", "export const relation = {}; export const anotherRelation = {};");
    fixture.write("exports-check/runtime.ts", "export function startRuntime() {}");
    fixture.write("exports-check/screen.tsx", "export function Screen() { return null; }");
    fixture.write(
      "exports-check/main.ts",
      "import * as relations from './relations.js'; async function start() { const { startRuntime } = await import('./runtime.js'); startRuntime({ ...relations }); } const Screen = lazy(() => import('./screen').then(module => ({ default: module.Screen })));",
    );
    fixture.write(
      "exports-check/runtime.spec.ts",
      "import { startRuntime } from './runtime.js'; import { relation } from './relations.js'; import { Screen } from './screen';",
    );
    // Act + Assert
    const consumed = fixture.checkExports();
    expect(consumed.status, consumed.stdout + consumed.stderr).toBe(0);
    const production = fixture.checkTestOnlyExports();
    expect(production.status, production.stdout + production.stderr).toBe(0);
    fixture.write("exports-check/unused.ts", "export const obsolete = 1;");
    fixture.write(
      "exports-check/screen.tsx",
      "export function Screen() { return null; } export const unusedScreenHelper = 1;",
    );
    const unused = fixture.checkExports();
    expect(unused.status).toBe(1);
    expect(unused.stdout).toContain("obsolete");
    expect(unused.stdout).toContain("unusedScreenHelper");
    expect(unused.stdout).not.toContain("relation (never imported)");
  });

  it("accepts public workspace imports, including types and literal dynamic imports", () => {
    // Arrange
    const fixture = createArchitectureFixture();
    onTestFinished(() => fixture.close());
    fixture.write(
      "application/backend/src/runtimes/http/src/allowed.ts",
      `
      import { value } from '@pleey/backend-identity/public';
      import type { Value } from '@pleey/backend-identity/public';
      export { value } from '@pleey/backend-identity/public';
      export const load = () => import('@pleey/backend-identity/public');
      export const result: Value = value;
    `,
    );
    // Act
    const result = fixture.check();
    // Assert
    expect(result.error).toBeUndefined();
    expect(result.status, result.stdout + result.stderr).toBe(0);
  });

  it("rejects private, aliased, undeclared, cyclic and reversed layer edges", () => {
    // Arrange
    const fixture = createArchitectureFixture();
    onTestFinished(() => fixture.close());
    const cases: Record<string, string> = {
      "application/backend/src/runtimes/http/src/relative.ts":
        "export { value } from '../../../modules/identity/src/public';",
      "application/backend/src/runtimes/http/src/alias.ts": "import type { Value } from 'private-backend/public';",
      "application/backend/src/runtimes/http/src/private.ts": "import('@pleey/backend-identity/src/public');",
      "application/backend/src/modules/identity/src/role.ts": "import('@pleey/backend-http/public');",
      "application/backend/src/runtimes/admin/src/peer.ts": "import('@pleey/backend-http/public');",
      "application/backend/src/runtimes/http/src/upgrade.ts": "import('@pleey/upgrade/public');",
      "application/upgrade/src/startup.ts": "import('@pleey/backend-http/runtime');",
      "application/backend/src/runtimes/http/src/main.ts": "export const value = 1;",
      "application/backend/src/modules/games/src/private-peer.ts": "import('@pleey/backend-identity/domain');",
      "application/backend/src/platform/primitives/src/business.ts": "import('@pleey/backend-identity/public');",
      "application/frontend/src/server.ts": "import('@pleey/backend-identity/public');",
      "application/backend/src/modules/identity/src/domain/invalid.ts": "import '../application/use-case';",
      "application/backend/src/modules/identity/src/domain/transaction.ts": "import '../exports/persistence';",
      "application/backend/src/modules/identity/src/exports/persistence.ts": "export const transaction = {};",
      "application/backend/src/runtimes/http/src/cycle-a.ts": "export { value } from './cycle-b';",
      "application/backend/src/runtimes/http/src/cycle-b.ts": "export { value } from './cycle-a';",
    };
    cases["application/backend/src/modules/identity/src/application/use-case.ts"] = "export const value = 1;";
    for (const [file, content] of Object.entries(cases)) fixture.write(file, content);
    // Act
    const result = fixture.check();
    // Assert
    expect(result.error).toBeUndefined();
    expect(result.status).not.toBe(0);
    const output = result.stdout + result.stderr;
    for (const rule of [
      "public-package-imports",
      "declared-workspace-dependency",
      "resolvable-imports",
      "modules-cannot-import-runtimes",
      "roles-cannot-import-peer-roles",
      "application-cannot-import-upgrade",
      "upgrade-cannot-import-serving-entrypoints",
      "peer-module-public-api",
      "platform-cannot-import-business-or-runtimes",
      "frontend-cannot-import-backend",
      "domain-dependency-direction",
      "acyclic-imports",
    ])
      expect(output).toContain(rule);
    for (const file of ["relative.ts", "alias.ts", "private.ts", "transaction.ts"]) expect(output).toContain(file);
  });

  it("rejects resolved native integrations even behind an alias or type-only import", () => {
    // Arrange
    const fixture = createArchitectureFixture();
    onTestFinished(() => fixture.close());
    fixture.write("node_modules/drizzle-orm/package.json", JSON.stringify({ name: "drizzle-orm", main: "index.ts" }));
    fixture.write("node_modules/drizzle-orm/index.ts", "export interface NativeDatabase { query(): void; }");
    fixture.write(
      "tsconfig.architecture.json",
      JSON.stringify({
        compilerOptions: {
          paths: { "native-store": ["./node_modules/drizzle-orm/index.ts"] },
        },
      }),
    );
    fixture.write(
      "application/backend/src/modules/identity/src/domain/native.ts",
      "import type { NativeDatabase } from 'native-store'; export type Database = NativeDatabase;",
    );
    // Act
    const result = fixture.check();
    // Assert
    expect(result.status).not.toBe(0);
    expect(result.stdout + result.stderr).toContain("core-cannot-import-native-integrations");
  });

  it("rejects package cycles even when individual files are acyclic", () => {
    // Arrange
    const fixture = createArchitectureFixture();
    onTestFinished(() => fixture.close());
    fixture.write(
      "application/backend/src/modules/games/src/identity.ts",
      "import type { Value } from '@pleey/backend-identity/public'; export type Identity = Value;",
    );
    fixture.write(
      "application/backend/src/modules/identity/src/game.ts",
      "import type { Value } from '@pleey/backend-games/public'; export type Game = Value;",
    );

    // Act
    const result = fixture.check();

    // Assert
    expect(result.error).toBeUndefined();
    expect(result.status).not.toBe(0);
    expect(result.stdout + result.stderr).toContain("backend-package-dependency-direction");
  });

  it("allows Nest injection decorators in core code while rejecting HTTP behavior", () => {
    // Arrange
    const fixture = createArchitectureFixture();
    onTestFinished(() => fixture.close());
    const path = "application/backend/src/modules/identity/src/domain/policy.ts";
    fixture.write(
      path,
      `
      import { Inject, Injectable } from '@nestjs/common';
      @Injectable()
      export class Policy {
        constructor(@Inject('clock') readonly clock: unknown) {}
      }
    `,
    );

    // Act + Assert
    const allowed = fixture.lintCore();
    expect(allowed.status, allowed.stdout + allowed.stderr).toBe(0);
    for (const source of [
      "import { BadRequestException } from '@nestjs/common'; export function fail() { throw new BadRequestException(); }",
      "import { Controller as HttpController } from '@nestjs/common'; @HttpController() export class Transport {}",
      "import * as Nest from '@nestjs/common'; @Nest.Controller() export class Transport {}",
      "export { Controller } from '@nestjs/common';",
      "export * from '@nestjs/common';",
      "import { IsString } from 'class-validator'; export class Command { @IsString() value!: string; }",
      "import { drizzle } from 'drizzle-orm/node-postgres'; export const db = drizzle();",
      "import { betterAuth } from 'better-auth'; export const auth = betterAuth({});",
      "import { Worker } from '@temporalio/worker'; export const worker = Worker;",
    ]) {
      fixture.write(path, source);
      const rejected = fixture.lintCore();
      expect(rejected.status, source).not.toBe(0);
    }
  });

  it.each([
    ["import('@pleey/backend-identity/public')", false],
    ["require.resolve('@pleey/backend-identity/public')", false],
    [
      "interface Capabilities { require(capability: string): void; } class Flags { require(capability: string) {} }",
      false,
    ],
    ["import(moduleName)", true],
    ["require(moduleName)", true],
    ["require.resolve(moduleName)", true],
    ["createRequire(filename)", true],
    ["new Function(source)", true],
    ["import { createRequire as load } from 'node:module'; load(filename)(moduleName)", true],
    ["const load = require; load(moduleName)", true],
    ["const { createRequire: load } = module; load(filename)(moduleName)", true],
    ["globalThis['require'](moduleName)", true],
    ["Function(source)()", true],
  ])("checks computed module loading: %s", (source, invalid) => {
    // Arrange + Act
    const violations = checkStaticModuleLoading("source.ts", source);
    // Assert
    expect(violations.length > 0).toBe(invalid);
  });
});
