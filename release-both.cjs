const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

if (!process.env.GH_TOKEN && !process.env.GITHUB_TOKEN) {
  throw new Error("Set GH_TOKEN or GITHUB_TOKEN with GitHub release permissions before publishing.");
}

const editions = [
  path.join(__dirname, "public editor"),
  path.join(__dirname, "Vexon Studios Editor")
];
const versions = editions.map((directory) => {
  const packagePath = path.join(directory, "package.json");
  return JSON.parse(fs.readFileSync(packagePath, "utf8")).version;
});

if (versions[0] !== versions[1]) {
  throw new Error(`Both editions must use the same release version (found ${versions.join(" and ")}).`);
}

for (const directory of editions) {
  const result = spawnSync(
    process.platform === "win32" ? "npm.cmd" : "npm",
    ["exec", "--", "electron-builder", "--win", "nsis", "--publish", "always"],
    { cwd: directory, env: process.env, stdio: "inherit", shell: process.platform === "win32" }
  );
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}
