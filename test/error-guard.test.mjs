import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  SnowflakeAnalyticsError, isSnowflakeAnalyticsError,
} from 'snowflake-analytics/errors';
import { isSnowflakeAnalyticsError as fromRoot } from 'snowflake-analytics';

test('isSnowflakeAnalyticsError matches the public class and code', () => {
  assert.equal(fromRoot, isSnowflakeAnalyticsError);
  const error = new SnowflakeAnalyticsError('Query failed', '002003');
  assert.ok(isSnowflakeAnalyticsError(error));
  assert.ok(isSnowflakeAnalyticsError(error, '002003'));
  assert.ok(isSnowflakeAnalyticsError(error, 'different', '002003'));
  assert.equal(isSnowflakeAnalyticsError(error, 'different'), false);
  assert.equal(isSnowflakeAnalyticsError({ code: '002003' }), false);
  assert.equal(isSnowflakeAnalyticsError(null), false);
});
