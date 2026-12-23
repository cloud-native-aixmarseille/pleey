import { describe, expect, it } from "vitest";
import { extractTopLevelDescribe } from "./check-naming.mjs";

describe("Suite naming guard", () => {
  it("reads the actual conditional suite title without mistaking conditions or comments for a suite", () => {
    // Arrange: native conditional suites allow calls and strings inside the condition.
    const source = `
      // describe('UnrelatedComment', () => {});
      describe.skipIf(!environment.has('database'))('Owner', () => {
        describe('Nested behavior', () => {});
      });
    `;
    // Act + Assert: a wrong suite title remains visible to the existing owner-name comparison.
    expect(extractTopLevelDescribe(source)).toBe("Owner");
    expect(extractTopLevelDescribe(`describe.runIf(Boolean(enabled))('WrongOwner', () => {});`)).toBe("WrongOwner");
  });
});
