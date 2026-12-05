import { describe, expect, it, onTestFinished } from "vitest";
import { checkStaticModuleLoading } from "./check-static-module-loading.mjs";
import { createArchitectureFixture } from "./test-utils/architecture-fixture.ts";

describe("architecture enforcement", () => {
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
    for (const file of ["relative.ts", "alias.ts", "private.ts"]) expect(output).toContain(file);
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
