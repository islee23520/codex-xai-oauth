import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import {
  REFRESH_SKEW_MS,
  XAI_OAUTH_CLIENT_ID,
  XAI_OAUTH_ISSUER,
  XAI_OAUTH_TOKEN_URL,
} from "./constants.js";
import { isRecord, numberField, stringField } from "./guards.js";
import type { StoredAuth } from "./types.js";

function configHome(): string {
  return process.env["XDG_CONFIG_HOME"] || join(homedir(), ".config");
}

export function defaultAuthPath(): string {
  return join(configHome(), "codex-xai-oauth", "auth.json");
}

export function authPath(): string {
  return process.env["CODEX_XAI_OAUTH_AUTH_FILE"] || grokAuthPath();
}

export function defaultGrokAuthPath(): string {
  return join(homedir(), ".grok", "auth.json");
}

export function grokAuthPath(): string {
  return process.env["CODEX_XAI_OAUTH_GROK_AUTH_FILE"] || defaultGrokAuthPath();
}

export function readStoredAuth(
  path: string = authPath(),
): StoredAuth | undefined {
  if (path === grokAuthPath()) {
    return (
      readGrokStoredAuth(path) ||
      (!process.env["CODEX_XAI_OAUTH_AUTH_FILE"]
        ? readPackageStoredAuth(defaultAuthPath())
        : undefined)
    );
  }
  return readPackageStoredAuth(path);
}

function readPackageStoredAuth(path: string): StoredAuth | undefined {
  if (!existsSync(path)) {
    return undefined;
  }
  try {
    const data: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (!isRecord(data)) {
      return undefined;
    }
    const access = stringField(data, "access");
    const refresh = stringField(data, "refresh");
    const expires = numberField(data, "expires");
    if (!access || !refresh || !expires) {
      return undefined;
    }
    return {
      provider: "xai-oauth",
      access,
      refresh,
      expires,
      tokenEndpoint: stringField(data, "tokenEndpoint") || XAI_OAUTH_TOKEN_URL,
      tokenType: stringField(data, "tokenType") || "Bearer",
    };
  } catch (error) {
    if (error instanceof Error) {
      return undefined;
    }
    throw error;
  }
}

function grokEntryKey(): string {
  return `${XAI_OAUTH_ISSUER}::${XAI_OAUTH_CLIENT_ID}`;
}

function parseGrokExpiry(value: string): number | undefined {
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? undefined : parsed;
}

function storedAuthFromGrokEntry(
  entry: Record<string, unknown>,
): StoredAuth | undefined {
  if (
    stringField(entry, "auth_mode") !== "oidc" ||
    stringField(entry, "oidc_issuer") !== XAI_OAUTH_ISSUER ||
    stringField(entry, "oidc_client_id") !== XAI_OAUTH_CLIENT_ID
  ) {
    return undefined;
  }
  const access = stringField(entry, "key");
  const refresh = stringField(entry, "refresh_token");
  const expiresAt = stringField(entry, "expires_at");
  if (!access || !refresh || !expiresAt) {
    return undefined;
  }
  const expires = parseGrokExpiry(expiresAt);
  if (!expires) {
    return undefined;
  }
  return {
    provider: "grok-oauth",
    access,
    refresh,
    expires,
    tokenEndpoint: XAI_OAUTH_TOKEN_URL,
    tokenType: "Bearer",
  };
}

export function readGrokStoredAuth(
  path: string = grokAuthPath(),
): StoredAuth | undefined {
  if (!existsSync(path)) {
    return undefined;
  }
  try {
    const data: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (!isRecord(data)) {
      return undefined;
    }
    for (const value of Object.values(data)) {
      if (!isRecord(value)) {
        continue;
      }
      const auth = storedAuthFromGrokEntry(value);
      if (auth) {
        return auth;
      }
    }
    return undefined;
  } catch (error) {
    if (error instanceof Error) {
      return undefined;
    }
    throw error;
  }
}

export function writeStoredAuth(
  auth: StoredAuth,
  path: string = authPath(),
): void {
  if (path === grokAuthPath()) {
    writeGrokStoredAuth(auth, path);
    return;
  }
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, JSON.stringify(auth, null, 2), { mode: 0o600 });
}

function readGrokAuthFile(path: string): Record<string, unknown> {
  if (!existsSync(path)) {
    return {};
  }
  try {
    const data: unknown = JSON.parse(readFileSync(path, "utf8"));
    return isRecord(data) ? data : {};
  } catch (error) {
    if (error instanceof Error) {
      return {};
    }
    throw error;
  }
}

function writeGrokStoredAuth(auth: StoredAuth, path: string): void {
  const data = readGrokAuthFile(path);
  data[grokEntryKey()] = {
    auth_mode: "oidc",
    expires_at: new Date(auth.expires).toISOString(),
    key: auth.access,
    oidc_client_id: XAI_OAUTH_CLIENT_ID,
    oidc_issuer: XAI_OAUTH_ISSUER,
    refresh_token: auth.refresh,
  };
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, JSON.stringify(data, null, 2), { mode: 0o600 });
}

export function oauthExpiry(timestampSeconds?: number): number {
  return Date.now() + Number(timestampSeconds || 3600) * 1000;
}

export function accessTokenIsExpiring(
  token: string | undefined,
  skewMs: number = REFRESH_SKEW_MS,
): boolean {
  if (!token) {
    return false;
  }
  const payload = token.split(".")[1];
  if (!payload) {
    return false;
  }
  try {
    let padded = payload.replace(/-/g, "+").replace(/_/g, "/");
    while (padded.length % 4 !== 0) {
      padded += "=";
    }
    const claims: unknown = JSON.parse(
      Buffer.from(padded, "base64").toString("utf8"),
    );
    if (!isRecord(claims)) {
      return false;
    }
    const exp = numberField(claims, "exp");
    return (
      typeof exp === "number" && exp * 1000 <= Date.now() + Math.max(0, skewMs)
    );
  } catch (error) {
    if (error instanceof Error) {
      return false;
    }
    throw error;
  }
}
