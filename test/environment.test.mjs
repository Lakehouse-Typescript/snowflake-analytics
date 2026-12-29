import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("the optional .env file supplies defaults and preserves shell values", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "snowflake-env-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const module = new URL("../dist/environment.js", import.meta.url);
  const program = `
    import { loadEnvironment } from ${JSON.stringify(module.href)};
    loadEnvironment();
    console.log(JSON.stringify([process.env.SNOWFLAKE_ROLE, process.env.SNOWFLAKE_WAREHOUSE]));
  `;
  const load = () => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", program], {
    cwd, encoding: "utf8", env: { SNOWFLAKE_ROLE: "shell" },
  }));
  assert.deepEqual(load(), ["shell", null]);
  await writeFile(join(cwd, ".env"), 'SNOWFLAKE_ROLE=file\nSNOWFLAKE_WAREHOUSE="east #1" # comment\n');
  assert.deepEqual(load(), ["shell", "east #1"]);
});
