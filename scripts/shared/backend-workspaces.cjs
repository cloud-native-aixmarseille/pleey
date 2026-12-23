const { existsSync, readdirSync, readFileSync } = require("node:fs");
const { join } = require("node:path");

function backendWorkspaces(root) {
  return ["modules", "platform", "runtimes"].flatMap((group) => {
    const directory = join(root, "application/backend/src", group);
    if (!existsSync(directory)) return [];
    return readdirSync(directory).flatMap((leaf) => {
      const relative = `application/backend/src/${group}/${leaf}`;
      const manifest = join(root, relative, "package.json");
      if (!existsSync(manifest)) return [];
      return [{ directory: relative, name: JSON.parse(readFileSync(manifest, "utf8")).name, group }];
    });
  });
}
module.exports = { backendWorkspaces };
