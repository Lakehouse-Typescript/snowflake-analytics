import snowflake from "snowflake-sdk";
import type { Connection, ConnectionOptions } from "snowflake-sdk";
import { SnowflakeAnalyticsError } from "./errors.js";

export interface SnowflakeAnalyticsConnection {
  account: string;
  username: string;
  password?: string;
  authenticator?: string;
  token?: string;
  privateKeyPath?: string;
  privateKeyPass?: string;
  warehouse?: string;
  database?: string;
  schema?: string;
  role?: string;
}

export interface SnowflakeQueryOptions {
  binds?: Array<string | number>;
  signal?: AbortSignal;
}

export interface SnowflakeQueryResult {
  rows: Array<Record<string, unknown>>;
  queryId?: string;
}

export function snowflakeConnectionFromEnv(environment: NodeJS.ProcessEnv = process.env): SnowflakeAnalyticsConnection {
  const account = environment.SNOWFLAKE_ACCOUNT?.trim();
  const username = (environment.SNOWFLAKE_USERNAME ?? environment.SNOWFLAKE_USER)?.trim();
  const password = environment.SNOWFLAKE_PASSWORD;
  const authenticator = environment.SNOWFLAKE_AUTHENTICATOR?.trim();
  const token = environment.SNOWFLAKE_TOKEN;
  const privateKeyPath = environment.SNOWFLAKE_PRIVATE_KEY_PATH;
  const privateKeyPass = environment.SNOWFLAKE_PRIVATE_KEY_PASSPHRASE;
  if (!account || !username) {
    throw new SnowflakeAnalyticsError("Set SNOWFLAKE_ACCOUNT and SNOWFLAKE_USERNAME in the environment", "MISSING_CONNECTION_CONFIG");
  }
  const hasPassword = Boolean(password);
  const hasKey = Boolean(privateKeyPath);
  const hasToken = Boolean(token);
  const externalBrowser = authenticator?.toUpperCase() === "EXTERNALBROWSER";
  if (!hasPassword && !hasKey && !hasToken && !externalBrowser) {
    throw new SnowflakeAnalyticsError("Configure a password, private key, OAuth token, or EXTERNALBROWSER authenticator", "MISSING_AUTHENTICATION");
  }
  return {
    account,
    username,
    ...(password ? { password } : {}),
    ...(authenticator ? { authenticator } : {}),
    ...(token ? { token } : {}),
    ...(privateKeyPath ? { privateKeyPath } : {}),
    ...(privateKeyPass ? { privateKeyPass } : {}),
    ...(environment.SNOWFLAKE_WAREHOUSE ? { warehouse: environment.SNOWFLAKE_WAREHOUSE } : {}),
    ...(environment.SNOWFLAKE_DATABASE ? { database: environment.SNOWFLAKE_DATABASE } : {}),
    ...(environment.SNOWFLAKE_SCHEMA ? { schema: environment.SNOWFLAKE_SCHEMA } : {}),
    ...(environment.SNOWFLAKE_ROLE ? { role: environment.SNOWFLAKE_ROLE } : {})
  };
}

function driverOptions(config: SnowflakeAnalyticsConnection): ConnectionOptions {
  const authenticator = config.authenticator
    ?? (config.privateKeyPath ? "SNOWFLAKE_JWT" : config.token ? "OAUTH" : undefined);
  return {
    account: config.account,
    username: config.username,
    application: "snowflake-analytics",
    rowMode: "object",
    ...(config.password ? { password: config.password } : {}),
    ...(authenticator ? { authenticator } : {}),
    ...(config.token ? { token: config.token } : {}),
    ...(config.privateKeyPath ? { privateKeyPath: config.privateKeyPath } : {}),
    ...(config.privateKeyPass ? { privateKeyPass: config.privateKeyPass } : {}),
    ...(config.warehouse ? { warehouse: config.warehouse } : {}),
    ...(config.database ? { database: config.database } : {}),
    ...(config.schema ? { schema: config.schema } : {}),
    ...(config.role ? { role: config.role } : {})
  };
}

function connect(connection: Connection): Promise<void> {
  return new Promise((resolve, reject) => {
    connection.connect((error) => error ? reject(error) : resolve());
  });
}

function destroy(connection: Connection): Promise<void> {
  return new Promise((resolve, reject) => {
    connection.destroy((error) => error ? reject(error) : resolve());
  });
}

function execute(
  connection: Connection,
  sqlText: string,
  { binds, signal }: SnowflakeQueryOptions = {}
): Promise<SnowflakeQueryResult> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    let completed = false;
    const cancel = () => {
      try {
        statement.cancel(() => {});
      } catch {
        // Keep the session reserved until the driver completes the original statement.
      }
    };
    const statement = connection.execute({
      sqlText,
      ...(binds ? { binds } : {}),
      complete: (error, statement, rows) => {
        completed = true;
        signal?.removeEventListener("abort", cancel);
        if (error) {
          reject(error);
          return;
        }
        const queryId = statement?.getQueryId();
        resolve({
          rows: (rows ?? []).map((row) => Object.fromEntries(
            Object.entries(row as Record<string, unknown>).map(([key, value]) => [key.toLowerCase(), value])
          )),
          ...(queryId ? { queryId } : {})
        });
      }
    });
    if (!completed && signal) {
      if (signal.aborted) cancel();
      else signal.addEventListener("abort", cancel, { once: true });
    }
  });
}

export class SnowflakeAnalyticsClient {
  private connectionPromise: Promise<Connection> | undefined;
  private queue: Promise<void> = Promise.resolve();
  private closed = false;

  constructor(private readonly config: SnowflakeAnalyticsConnection) {}

  async query(sqlText: string, options: SnowflakeQueryOptions = {}): Promise<SnowflakeQueryResult> {
    if (Array.isArray(options)) throw new TypeError("Pass query parameters as { binds }");
    const { binds, signal } = options;
    if (this.closed) throw new SnowflakeAnalyticsError("This Snowflake client has been closed", "CLIENT_CLOSED");
    signal?.throwIfAborted();
    const result = this.queue.then(async () => {
      signal?.throwIfAborted();
      const connection = await this.getConnection();
      return execute(connection, sqlText, {
        ...(binds && { binds }),
        ...(signal && { signal })
      });
    });
    // The caller can leave immediately. The next statement waits for the driver.
    this.queue = result.then(() => undefined, () => undefined);
    if (!signal) return result;
    return new Promise((resolve, reject) => {
      const abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      result.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
    });
  }

  async health(): Promise<{ account: string; role: string }> {
    const result = await this.query("SELECT CURRENT_ACCOUNT() AS account, CURRENT_ROLE() AS role");
    const row = result.rows[0] ?? {};
    return {
      account: String(row.account ?? ""),
      role: String(row.role ?? "")
    };
  }

  /** Calls `close()` at the end of an `await using` scope. */
  [Symbol.asyncDispose](): Promise<void> {
    return this.close();
  }

  async close(): Promise<void> {
    this.closed = true;
    await this.queue;
    const pending = this.connectionPromise;
    this.connectionPromise = undefined;
    if (!pending) return;
    try {
      await destroy(await pending);
    } catch {
      // The process is already shutting down; the connection can be released by the driver.
    }
  }

  private async getConnection(): Promise<Connection> {
    if (!this.connectionPromise) {
      const connection = snowflake.createConnection(driverOptions(this.config));
      this.connectionPromise = (async () => {
        try {
          await connect(connection);
          await execute(connection, "ALTER SESSION SET TIMEZONE = UTC");
          return connection;
        } catch (error) {
          await destroy(connection).catch(() => undefined);
          throw error;
        }
      })().catch((error: unknown) => {
        this.connectionPromise = undefined;
        throw error;
      });
    }
    return this.connectionPromise;
  }
}
