import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

test("compiled plans use the entire stdout stream for JSON", () => {
  const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
  const stdout = execFileSync(process.execPath, [
    cli, "warehouse-usage", "--compile", "--start-time", "2025-01-01", "--end-time", "2025-01-02",
  ], { encoding: "utf8" });
  assert.equal(typeof JSON.parse(stdout).sqlText, "string");
});

test("help, version and compile work without loading the database driver", () => {
  const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
  const hook = [
    "import { registerHooks } from 'node:module';",
    "registerHooks({ resolve(id, context, next) {",
    "  if (id === 'snowflake-sdk') throw new Error('unexpected driver import');",
    "  return next(id, context);",
    "} });",
  ].join("");
  const preload = "data:text/javascript," + encodeURIComponent(hook);
  for (const args of [["--help"], ["--version"], ["warehouse-usage", "--compile", "--start-time", "2025-01-01", "--end-time", "2025-01-02"]]) {
    assert.ok(execFileSync(process.execPath, ["--import", preload, cli, ...args]).length);
  }
});
