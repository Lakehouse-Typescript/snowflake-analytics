import { createReadStream } from "node:fs";
import { access, readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnvironment } from "./environment.js";
import { defaultTimeRange, getAnalytics } from "./analytics.js";
import { SnowflakeAnalyticsClient, snowflakeConnectionFromEnv } from "./client.js";
import { SnowflakeAnalyticsError } from "./errors.js";
import { normalizeTimeRange } from "./sql.js";
import type { AnalyticsGrain, QueryPerformanceRequest } from "./types.js";

loadEnvironment();

const PORT = Number(process.env.PORT ?? 3010);
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65_535) {
  throw new Error("PORT must be an integer between 1 and 65535");
}
const WEB_DIRECTORY = resolve(fileURLToPath(new URL(".", import.meta.url)), "web");
const CONTENT_TYPES: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml"
};

let client: SnowflakeAnalyticsClient | undefined;
let configurationMessage = "";
try {
  client = new SnowflakeAnalyticsClient(snowflakeConnectionFromEnv());
} catch (error) {
  configurationMessage = error instanceof Error ? error.message : "Snowflake connection settings are incomplete";
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff"
  });
  response.end(JSON.stringify(body));
}

function queryRequest(url: URL): QueryPerformanceRequest {
  const defaults = defaultTimeRange(new Date(), 30);
  const startTime = url.searchParams.get("startTime") ?? defaults.startTime;
  const endTime = url.searchParams.get("endTime") ?? defaults.endTime;
  const grainValue = url.searchParams.get("grain") ?? "day";
  if (grainValue !== "day" && grainValue !== "hour") throw new SnowflakeAnalyticsError("grain must be day or hour", "INVALID_GRAIN");
  const limitValue = url.searchParams.get("limit");
  const limit = limitValue === null ? 10_000 : Number(limitValue);
  const range = normalizeTimeRange({ startTime, endTime });
  return {
    ...range,
    ...(url.searchParams.get("warehouse") ? { warehouse: url.searchParams.get("warehouse")! } : {}),
    ...(url.searchParams.get("user") ? { user: url.searchParams.get("user")! } : {}),
    ...(url.searchParams.get("queryTag") ? { queryTag: url.searchParams.get("queryTag")! } : {}),
    grain: grainValue as AnalyticsGrain,
    limit
  };
}

async function handleApi(request: IncomingMessage, response: ServerResponse, url: URL): Promise<void> {
  if (request.method !== "GET") {
    sendJson(response, 405, { error: "Use GET for analytics requests" });
    return;
  }
  if (url.pathname === "/api/health") {
    if (!client) {
      sendJson(response, 200, { configured: false, connected: false, message: configurationMessage });
      return;
    }
    try {
      const health = await client.health();
      sendJson(response, 200, { configured: true, connected: true, ...health });
    } catch {
      sendJson(response, 200, { configured: true, connected: false, message: "Connection is configured. Check account access and warehouse availability." });
    }
    return;
  }
  if (url.pathname === "/api/analytics") {
    if (!client) {
      sendJson(response, 503, { error: configurationMessage || "Configure a Snowflake connection to load analytics." });
      return;
    }
    try {
      const analytics = await getAnalytics(client, queryRequest(url));
      sendJson(response, 200, analytics);
    } catch (error) {
      if (error instanceof SnowflakeAnalyticsError) {
        sendJson(response, 400, { error: error.message, code: error.code });
      } else {
        const details = error instanceof Error ? error.message : String(error);
        console.error(`Analytics query failed: ${details}`);
        sendJson(response, 503, { error: "Snowflake could not return this report. Check the connection and Account Usage role grants." });
      }
    }
    return;
  }
  sendJson(response, 404, { error: "API route not found" });
}

async function serveDashboard(request: IncomingMessage, response: ServerResponse, pathname: string): Promise<void> {
  if (request.method !== "GET") {
    response.writeHead(405);
    response.end("Method not allowed");
    return;
  }
  const dashboardPath = pathname === "/" ? "index.html" : decodeURIComponent(pathname.slice(1));
  const normalized = normalize(join(WEB_DIRECTORY, dashboardPath));
  if (!normalized.startsWith(`${WEB_DIRECTORY}${sep}`) && normalized !== join(WEB_DIRECTORY, "index.html")) {
    response.writeHead(404);
    response.end("Not found");
    return;
  }
  try {
    await access(normalized);
    const contentType = CONTENT_TYPES[extname(normalized)] ?? "application/octet-stream";
    response.writeHead(200, { "content-type": contentType, "x-content-type-options": "nosniff" });
    createReadStream(normalized).pipe(response);
  } catch {
    try {
      const index = await readFile(join(WEB_DIRECTORY, "index.html"));
      response.writeHead(200, { "content-type": CONTENT_TYPES[".html"]! });
      response.end(index);
    } catch {
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      response.end("Dashboard assets are not built. Run npm run build.");
    }
  }
}

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://localhost");
  const action = url.pathname.startsWith("/api/")
    ? handleApi(request, response, url)
    : serveDashboard(request, response, url.pathname);
  void action.catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Request failed: ${message}`);
    if (!response.headersSent) sendJson(response, 500, { error: "Request failed" });
    else response.destroy();
  });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Snowflake Analytics listening at http://127.0.0.1:${PORT}`);
});

async function shutdown(): Promise<void> {
  server.close();
  await client?.close();
}

process.once("SIGINT", () => void shutdown());
process.once("SIGTERM", () => void shutdown());
