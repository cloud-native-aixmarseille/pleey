import { runProject as checkInstantiation } from "./check-di-instantiation.mjs";
import { runProject as checkDomainErrors } from "./check-domain-errors.mjs";
import { runProject as checkInvariants } from "./check-invariant-arguments.mjs";
import { runProject as checkExports } from "./check-module-exports.mjs";
import { runProject as checkNaming } from "./check-naming.mjs";
import { runProject as checkPagination } from "./check-pagination.mjs";
import { runProject as checkResolvers } from "./check-resolver-use-cases.mjs";

const project = process.argv[2];
if (project !== "upgrade" && !project?.startsWith("backend-")) {
  throw new Error("Specify an existing backend or upgrade workspace package.");
}

for (const check of [
  checkNaming,
  checkInstantiation,
  checkExports,
  checkInvariants,
  checkDomainErrors,
  checkPagination,
]) {
  check(project);
}
if (project === "backend-http") checkResolvers();
