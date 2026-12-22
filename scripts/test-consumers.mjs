/** Installs the packed package into each consumer app, as a user would, and tests it in a browser. */
import { exec } from "node:child_process";
import { mkdirSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(exec);
const consumers = process.argv.length > 2 ? process.argv.slice(2) : ["marko5", "marko6"];

rmSync(".pack", { recursive: true, force: true });
mkdirSync(".pack");
const { stdout } = await run("npm pack --pack-destination .pack --json");
const tarball = path.resolve(".pack/marko-webmcp.tgz");
renameSync(path.join(".pack", JSON.parse(stdout)[0].filename), tarball);

const results = await Promise.allSettled(
  consumers.map(async (name) => {
    const cwd = path.resolve("test/consumers", name);
    // Named explicitly, or npm keeps an installed copy whose version has not changed.
    await run(`npm install --no-save --no-audit --no-fund "${tarball}"`, { cwd });
    return run(`node --test --test-timeout=60000 --test-reporter=spec ${name}.test.mjs`, { cwd });
  }),
);
for (const { value, reason } of results) {
  console.log(value?.stdout ?? `${reason.message}\n${reason.stdout}\n${reason.stderr}`);
}
if (results.some(({ status }) => status === "rejected")) process.exit(1);
