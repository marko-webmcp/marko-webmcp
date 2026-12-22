import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync } from "node:fs";

const mtc = "node_modules/@marko/type-check/dist/cli.js";
const assets = [
  "transform.cjs",
  "tags/webmcp-tool/marko-tag.json",
  "tags/webmcp-tool-class/marko-tag.json",
];

// mtc builds incrementally: with its build info left behind, it would emit nothing into an empty dist.
for (const output of ["dist", "tsconfig.tsbuildinfo"]) rmSync(output, { recursive: true, force: true });
// marko.json points at dist/tags, and the compiler requires the directory to exist.
mkdirSync("dist/tags", { recursive: true });
execFileSync(process.execPath, [mtc], { stdio: "inherit" });
for (const asset of assets) cpSync(`src/${asset}`, `dist/${asset}`);
