import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";

// Runs against the isolated HTTP role while all processing consumers are stopped.
const { v7: uuidv7 } = createRequire("/workspace/application/frontend/package.json")("uuid");
const origin = "https://pleey.test";
const endpoint = "http://pleey-backend-http:3000";
let cookie = "";
async function post(path, body) {
  const multipart = body instanceof FormData;
  const response = await fetch(endpoint + path, {
    method: "POST",
    headers: {
      origin,
      cookie,
      "apollo-require-preflight": "true",
      ...(multipart ? {} : { "content-type": "application/json" }),
    },
    body: multipart ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  assert.equal(response.status, 200, `Fixture request failed: ${path}`);
  return response;
}
async function graphql(query, variables) {
  const { data, errors } = await (await post("/graphql", { query, variables })).json();
  assert.equal(errors, undefined, "Fixture GraphQL request failed");
  return data;
}
const identity = randomUUID();
const account = await post("/api/auth/sign-up/email", {
  name: `restore_${identity.slice(0, 8)}`,
  email: `restore-${identity}@example.test`,
  password: randomUUID(),
});
cookie = account.headers
  .getSetCookie()
  .map((value) => value.split(";")[0])
  .join("; ");
const { createOrganization } = await graphql("mutation($name:String!){createOrganization(input:{name:$name}){id}}", {
  name: `Storage restore ${identity}`,
});
const { createProject } = await graphql(
  'mutation($organization:ID!){createProject(organizationId:$organization,input:{name:"Pending import"}){id}}',
  { organization: createOrganization.id },
);
const submissionId = uuidv7();
const form = new FormData();
form.set(
  "operations",
  JSON.stringify({
    query: "mutation($input:SubmitImportInput!){submitImport(input:$input){id status}}",
    variables: {
      input: {
        submissionId,
        projectId: createProject.id,
        gameType: "quiz",
        title: "Recovered pending import",
        file: null,
      },
    },
  }),
);
form.set("map", JSON.stringify({ file: ["variables.input.file"] }));
form.set(
  "file",
  new Blob(["Prompt: Restore this question\nTime: 15\nPoints: 100\n- [x] Correct\n- [ ] Incorrect"], {
    type: "text/plain",
  }),
  "restore.txt",
);
const { data, errors } = await (await post("/graphql", form)).json();
assert.equal(errors, undefined, "Fixture submission failed");
assert.equal(data.submitImport.id, submissionId);
assert.equal(data.submitImport.status, "QUEUED");
console.log(JSON.stringify({ submissionId }));
