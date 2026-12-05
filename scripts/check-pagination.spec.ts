import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import * as graphql from "graphql";
import { describe, expect, it } from "vitest";

const sharedCheckerPath = [
  resolve(import.meta.dirname, "check-pagination.mjs"),
  "/usr/src/shared-scripts/check-pagination.mjs",
].find(existsSync);
if (!sharedCheckerPath) throw new Error("Unable to locate the pagination guard for tests.");
const sharedChecker = pathToFileURL(sharedCheckerPath).href;
const definitions = `
  declare function Query(output: unknown): MethodDecorator;
  class PaginationInput { page = 1; pageSize = 9; }
  class Item { id!: string; }
  function Paginated(item: typeof Item) {
    class PaginatedType { items!: Item[]; page!: number; pageSize!: number; totalPages!: number; totalCount!: number; overallCount!: number; }
    return PaginatedType;
  }
  const PageBase = Paginated(Item);
  class ItemPage extends PageBase {}
`;

// These fixtures exercise the checker against newly added code, including aliases,
// rather than asserting a snapshot of currently compliant production files.
// Their programs only need ECMAScript types, not DOM or ambient package declarations.
describe("pagination guard", () => {
  it.each([
    [
      "accepts a shared page",
      `@Query(() => ItemPage) list(input: PaginationInput): ItemPage { return {} as ItemPage; }`,
      false,
    ],
    ["rejects a raw list", `@Query(() => [Item]) list(): Item[] { return []; }`, true],
    ["rejects a custom array wrapper", `@Query(() => Item) list() { return { entries: [] as Item[] }; }`, true],
    ["rejects missing pagination input", `@Query(() => ItemPage) list(): ItemPage { return {} as ItemPage; }`, true],
  ])("%s", async (_name, method, rejected) => {
    // Arrange
    const { checkBackendPagination } = await import(sharedChecker);
    const directory = mkdtempSync(join(tmpdir(), "pleey-pagination-guard-"));
    mkdirSync(join(directory, "src"));
    symlinkSync(resolve(process.cwd(), "node_modules"), join(directory, "node_modules"), "dir");
    writeFileSync(
      join(directory, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: { experimentalDecorators: true, skipLibCheck: true, lib: ["es2022"], types: [] },
        include: ["src/**/*.ts"],
      }),
    );
    writeFileSync(join(directory, "src/resolver.ts"), `${definitions}\nclass Resolver { ${method} }`);
    try {
      // Act
      const failures = checkBackendPagination(directory);
      // Assert
      expect(failures.length > 0).toBe(rejected);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it.each([
    [
      "accepts deterministic bounded reads",
      "[desc(items.createdAt), desc(items.id)]",
      ".offset(pagination.skip).limit(pagination.pageSize)",
      false,
    ],
    ["rejects bypassed limits", "[asc(items.id)]", ".offset(0).limit(1000000)", true],
    ["rejects unbounded reads", "[asc(items.id)]", "", true],
    [
      "rejects unstable ordering",
      "[desc(items.createdAt)]",
      ".offset(pagination.skip).limit(pagination.pageSize)",
      true,
    ],
    [
      "accepts forwarded page bounds",
      "[asc(items.id)]",
      ".offset(pagination.skip).limit(pagination.pageSize)",
      false,
      "repeatable read",
      true,
    ],
    [
      "accepts a query builder with selected direction",
      "[direction(items.id)]",
      ".offset(pagination.skip).limit(pagination.pageSize)",
      false,
      "repeatable read",
      false,
      "transaction",
      true,
    ],
    [
      "rejects a query builder using the outer connection",
      "[asc(items.id)]",
      ".offset(pagination.skip).limit(pagination.pageSize)",
      true,
      "repeatable read",
      false,
      "database",
      true,
    ],
    [
      "rejects weaker isolation",
      "[asc(items.id)]",
      ".offset(pagination.skip).limit(pagination.pageSize)",
      true,
      "read committed",
    ],
    [
      "rejects a helper using the outer connection",
      "[asc(items.id)]",
      ".offset(pagination.skip).limit(pagination.pageSize)",
      true,
      "repeatable read",
      true,
      "database",
    ],
  ])(
    "%s",
    async (_name, order, window, rejected, isolation = "repeatable read", delegated = false, receiver = "transaction", builder = false) => {
      // Arrange
      const { checkBackendPagination } = await import(sharedChecker);
      const directory = mkdtempSync(join(tmpdir(), "pleey-pagination-guard-"));
      mkdirSync(join(directory, "src"));
      symlinkSync(resolve(process.cwd(), "node_modules"), join(directory, "node_modules"), "dir");
      writeFileSync(
        join(directory, "tsconfig.json"),
        JSON.stringify({
          compilerOptions: { skipLibCheck: true, lib: ["es2022"], types: [] },
          include: ["src/**/*.ts"],
        }),
      );
      mkdirSync(join(directory, "src/infrastructure"));
      const source = builder ? `this.selectItems(${receiver})` : `${receiver}.select().from(items)`;
      const query = `${source}.orderBy(...${order})${window}`;
      const helper = delegated
        ? `rows(transaction: any, take: number, skip: number) {
      return ${query.replaceAll("pagination.pageSize", "take").replaceAll("pagination.skip", "skip")};
    }`
        : "";
      writeFileSync(
        join(directory, "src/infrastructure/repository.ts"),
        `declare const database: any; declare const items: any;
       declare function asc(value: unknown): unknown; declare function desc(value: unknown): unknown;
       declare class PaginationQueryNormalizer { normalizeQuery(input: object): { skip: number; pageSize: number }; }
       declare const normalizer: PaginationQueryNormalizer;
       class Repository {
         selectItems(connection: any) { return connection.select().from(items); }
         ${helper} list() { const direction = true ? asc : desc; const pagination = normalizer.normalizeQuery({});
         return database.transaction((transaction) => ${delegated ? "this.rows(transaction, pagination.pageSize, pagination.skip)" : query},
           { isolationLevel: '${isolation}' }); } }`,
      );
      try {
        // Act
        const failures = checkBackendPagination(directory);
        // Assert
        expect(failures.length > 0).toBe(rejected);
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    },
  );

  it.each([
    [
      "accepts metadata in fragments",
      "query($input: PaginationInput!) { things(input: $input) { ...PageFields } } fragment PageFields on Page { items { id } page pageSize totalPages totalCount overallCount }",
      false,
    ],
    [
      "rejects missing navigation metadata",
      "query($input: PaginationInput!) { things(input: $input) { items { id } } }",
      true,
    ],
    [
      "rejects missing pagination input",
      "query { things { items { id } page pageSize totalPages totalCount overallCount } }",
      true,
    ],
  ])("%s", async (_name, document, rejected) => {
    // Arrange
    const { checkPaginationOperations } = await import(sharedChecker);
    const schema =
      "input PaginationInput { page: Int pageSize: Int } type Item { id: ID! } type Page { items: [Item!]! page: Int! pageSize: Int! totalPages: Int! totalCount: Int! overallCount: Int! } type Query { things(input: PaginationInput): Page! }";
    // Act
    const failures = checkPaginationOperations(schema, [["operation.graphql", document]], graphql);
    // Assert
    expect(failures.length > 0).toBe(rejected);
  });

  it.each([
    ["accepts metadata in another file", "page pageSize totalPages totalCount overallCount", undefined],
    ["rejects incomplete shared metadata", "page pageSize", "operation.graphql: things must select"],
    [
      "identifies invalid fragment fields",
      "page pageSize totalPages totalCount overallCount missing",
      'fields.graphql: Cannot query field "missing"',
    ],
  ])("%s", async (_name, fields, expectedFailure) => {
    // Arrange
    const { checkPaginationOperations } = await import(sharedChecker);
    const schema =
      "input PaginationInput { page: Int pageSize: Int } type Item { id: ID! } type Page { items: [Item!]! page: Int! pageSize: Int! totalPages: Int! totalCount: Int! overallCount: Int! } type Query { things(input: PaginationInput): Page! }";
    const documents = [
      ["operation.graphql", "query Things($input: PaginationInput!) { things(input: $input) { ...PageFields } }"],
      ["fields.graphql", `fragment PageFields on Page { items { id } ${fields} }`],
    ];
    // Act
    const failures = checkPaginationOperations(schema, documents, graphql);
    // Assert
    expect(failures).toEqual(expectedFailure ? [expect.stringContaining(expectedFailure)] : []);
  });
});
