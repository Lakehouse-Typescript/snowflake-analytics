import assert from "node:assert/strict";
import { test } from "node:test";
import snowflake from "snowflake-sdk";
import { SnowflakeAnalyticsClient } from "../dist/index.js";

test("abort skips queued work and cancels the active statement before the session is reused", { timeout: 5000 }, async (t) => {
  const started = Promise.withResolvers();
  const sent = [];
  let cancels = 0;
  let closed = false;
  t.mock.method(snowflake, "createConnection", () => ({
    connect(done) { done(); },
    execute({ sqlText, binds, complete }) {
      const statement = { getQueryId: () => sqlText, cancel() { cancels++; } };
      if (sqlText.startsWith("ALTER SESSION")) complete(null, statement, []);
      else {
        sent.push([sqlText, binds]);
        if (sqlText === "active") started.resolve(() => complete(new Error("cancelled"), statement));
        else complete(null, statement, [{ VALUE: 1 }]);
      }
      return statement;
    },
    destroy(done) { closed = true; done(); }
  }));
  const client = new SnowflakeAnalyticsClient({ account: "a", username: "b" });
  const reason = new Error("caller stopped");
  await assert.rejects(client.query("never", { signal: AbortSignal.abort(reason) }), reason);
  const active = new AbortController();
  const queued = new AbortController();
  const first = client.query("active", { signal: active.signal });
  const finish = await started.promise;
  const second = client.query("queued", { signal: queued.signal });
  queued.abort(reason);
  await assert.rejects(second, reason);
  assert.equal(cancels, 0);
  active.abort(reason);
  await assert.rejects(first, reason);
  assert.equal(cancels, 1);
  const third = client.query("select ?", { binds: [1] });
  const closing = client.close();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(closed, false);
  assert.deepEqual(sent, [["active", undefined]]);
  finish();
  assert.deepEqual((await third).rows, [{ value: 1 }]);
  await closing;
  assert.equal(closed, true);
  assert.deepEqual(sent, [["active", undefined], ["select ?", [1]]]);
});
