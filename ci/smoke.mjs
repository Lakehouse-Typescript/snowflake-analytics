import assert from 'node:assert/strict';
import { buildWarehouseUsageQuery } from '../src/sql.ts';

const warehouse = "Sales' East";
const request = { startTime: '2026-01-01T00:00:00Z', endTime: '2026-01-02T00:00:00Z', warehouse };
const { sqlText, binds } = buildWarehouseUsageQuery(request);
assert.equal(sqlText.includes(warehouse), false);
assert.equal(binds[2], warehouse);
assert.equal(sqlText.match(/\?/g).length, binds.length);
assert.throws(() => buildWarehouseUsageQuery({ ...request, endTime: request.startTime }));
