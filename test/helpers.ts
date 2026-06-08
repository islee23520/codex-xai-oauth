import { mkdtempSync, rmSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { StoredAuth } from "../src/xai/index.js";

const originalFetch = globalThis.fetch;
const tempDirs: string[] = [];

export function useTempAuthFile(): string {
  const dir = mkdtempSync(join(tmpdir(), "codex-xai-oauth-"));
  tempDirs.push(dir);
  process.env["CODEX_XAI_OAUTH_AUTH_FILE"] = join(dir, "auth.json");
  process.env["CODEX_XAI_OAUTH_CODEX_CONFIG_FILE"] = join(
    dir,
    "codex-config.toml",
  );
  return dir;
}

export function authFixture(overrides: Partial<StoredAuth> = {}): StoredAuth {
  return {
    provider: "xai-oauth",
    access: "oauth-access",
    refresh: "oauth-refresh",
    expires: Date.now() + 3_600_000,
    tokenEndpoint: "https://auth.x.ai/oauth2/token",
    tokenType: "Bearer",
    ...overrides,
  };
}

export function cleanupEnv(): void {
  globalThis.fetch = originalFetch;
  delete process.env["CODEX_XAI_OAUTH_AUTH_FILE"];
  delete process.env["CODEX_XAI_OAUTH_CODEX_CONFIG_FILE"];
  delete process.env["CODEX_XAI_OAUTH_GROK_AUTH_FILE"];
  delete process.env["XAI_API_KEY"];
  delete process.env["XAI_BASE_URL"];
  delete process.env["XDG_CONFIG_HOME"];
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { force: true, recursive: true });
    }
  }
}

export async function getText(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = request(url, (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    });
    req.on("error", reject);
    req.end();
  });
}

export async function postJson(
  url: string,
  body: Record<string, unknown>,
): Promise<{ readonly json: unknown; readonly status: number }> {
  const payload = JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": Buffer.byteLength(payload),
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          resolve({
            status: response.statusCode ?? 0,
            json: text ? JSON.parse(text) : {},
          });
        });
      },
    );
    req.on("error", reject);
    req.end(payload);
  });
}

export async function postText(
  url: string,
  body: string,
): Promise<{
  readonly headers: Record<string, string>;
  readonly status: number;
  readonly text: string;
}> {
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": Buffer.byteLength(body),
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () => {
          const headers: Record<string, string> = {};
          for (const [key, value] of Object.entries(response.headers)) {
            if (typeof value === "string") {
              headers[key] = value;
            }
          }
          resolve({
            headers,
            status: response.statusCode ?? 0,
            text: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}

export async function getJson(
  url: string,
): Promise<{ readonly json: unknown; readonly status: number }> {
  return new Promise((resolve, reject) => {
    const req = request(url, (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve({
          status: response.statusCode ?? 0,
          json: text ? JSON.parse(text) : {},
        });
      });
    });
    req.on("error", reject);
    req.end();
  });
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function record(value: unknown): Record<string, unknown> {
  if (!isJsonObject(value)) {
    throw new Error("expected JSON object");
  }
  return value;
}
