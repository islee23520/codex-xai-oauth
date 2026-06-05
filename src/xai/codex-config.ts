import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const TABLE_HEADER = /^\s*\[([^\]]+)]\s*$/;
const STRING_VALUE = /^\s*([A-Za-z0-9_.-]+)\s*=\s*"([^"]*)"\s*$/;

export type CodexModelProviderCredentials = {
  readonly apiKey: string;
  readonly baseUrl: string;
  readonly configFile: string;
  readonly providerName: string;
};

export function codexConfigPath(): string {
  return (
    process.env["CODEX_XAI_OAUTH_CODEX_CONFIG_FILE"] ||
    join(homedir(), ".codex", "config.toml")
  );
}

function parseStringValue(line: string): readonly [string, string] | undefined {
  const match = STRING_VALUE.exec(line);
  if (!match) {
    return undefined;
  }
  const key = match[1];
  const value = match[2];
  if (!key || typeof value !== "string") {
    return undefined;
  }
  return [key, value];
}

function activeProviderName(lines: readonly string[]): string | undefined {
  for (const line of lines) {
    const parsed = parseStringValue(line);
    if (parsed?.[0] === "model_provider" && parsed[1].trim()) {
      return parsed[1].trim();
    }
  }
  return undefined;
}

function providerTable(
  lines: readonly string[],
  providerName: string,
): Record<string, string> {
  const targetHeader = `model_providers.${providerName}`;
  const values: Record<string, string> = {};
  let inTarget = false;
  for (const line of lines) {
    const header = TABLE_HEADER.exec(line);
    if (header) {
      inTarget = header[1] === targetHeader;
      continue;
    }
    if (!inTarget) {
      continue;
    }
    const parsed = parseStringValue(line);
    if (parsed) {
      values[parsed[0]] = parsed[1];
    }
  }
  return values;
}

export function readCodexModelProviderCredentials(
  path: string = codexConfigPath(),
): CodexModelProviderCredentials | undefined {
  if (!existsSync(path)) {
    return undefined;
  }
  const lines = readFileSync(path, "utf8").split(/\r?\n/);
  const providerName = activeProviderName(lines);
  if (!providerName) {
    return undefined;
  }
  const provider = providerTable(lines, providerName);
  const apiKey = provider["experimental_bearer_token"]?.trim();
  const baseUrl = provider["base_url"]?.trim();
  if (!apiKey || !baseUrl) {
    return undefined;
  }
  return { apiKey, baseUrl, configFile: path, providerName };
}
