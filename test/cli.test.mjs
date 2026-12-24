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
