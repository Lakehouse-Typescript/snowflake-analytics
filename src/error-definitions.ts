export class SnowflakeAnalyticsError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = 'SnowflakeAnalyticsError';
  }
}

/** Match SnowflakeAnalyticsError and optionally narrow its code. */
export function isSnowflakeAnalyticsError<
  Value extends SnowflakeAnalyticsError['code'],
>(
  error: unknown, code: Value, ...others: Value[]
): error is SnowflakeAnalyticsError & { readonly code: Value };
export function isSnowflakeAnalyticsError(
  error: unknown, ...codes: SnowflakeAnalyticsError['code'][]
): error is SnowflakeAnalyticsError;
export function isSnowflakeAnalyticsError(
  error: unknown, ...codes: SnowflakeAnalyticsError['code'][]
): error is SnowflakeAnalyticsError {
  return error instanceof SnowflakeAnalyticsError &&
    (codes.length === 0 || codes.includes(error.code));
}
