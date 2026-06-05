import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { credentialStatus } from "../xai/index.js";
import { currentPackageRoot, defaultMarketplaceRoot } from "./setup.js";

const PLUGIN_NAME = "codex-xai-oauth";

type Check = {
  readonly detail: string;
  readonly ok: boolean;
};

export type DoctorResult = {
  readonly checks: readonly Check[];
  readonly ok: boolean;
};

function commandOutput(command: string, args: readonly string[]): string {
  const result = spawnSync(command, [...args], { encoding: "utf8" });
  if (result.error || result.status !== 0) {
    return "";
  }
  return `${result.stdout}\n${result.stderr}`;
}

function hasCommand(command: string): boolean {
  const result = spawnSync(command, ["--version"], { encoding: "utf8" });
  return !result.error && result.status === 0;
}

export async function runDoctor(): Promise<DoctorResult> {
  const packageRoot = currentPackageRoot();
  const marketplaceRoot = defaultMarketplaceRoot();
  const status = await credentialStatus();
  const pluginList = commandOutput("codex", [
    "plugin",
    "list",
    "--marketplace",
    "linalab",
  ]);
  const mcpList = commandOutput("codex", ["mcp", "list"]);
  const checks: Check[] = [
    {
      ok: existsSync(join(packageRoot, ".codex-plugin", "plugin.json")),
      detail: "plugin manifest exists",
    },
    {
      ok: existsSync(join(packageRoot, "dist", "mcp", "server.js")),
      detail: "built MCP server exists",
    },
    {
      ok: existsSync(join(packageRoot, "dist", "cli.js")),
      detail: "built CLI exists",
    },
    {
      ok: hasCommand("codex"),
      detail: "codex command is available",
    },
    {
      ok: existsSync(
        join(marketplaceRoot, ".agents", "plugins", "marketplace.json"),
      ),
      detail: "local linalab marketplace exists",
    },
    {
      ok:
        pluginList.includes(`${PLUGIN_NAME}@linalab`) &&
        pluginList.includes("installed, enabled"),
      detail: "Codex plugin is installed and enabled",
    },
    {
      ok: mcpList.includes("xai-grok") && mcpList.includes("enabled"),
      detail: "xai-grok MCP server is registered",
    },
    {
      ok: true,
      detail: status.success
        ? `xAI credential source: ${status.credential_source}`
        : `xAI credentials missing; run login before live xAI calls: ${status.error}`,
    },
  ];
  return { checks, ok: checks.every((check) => check.ok) };
}

export function printDoctor(result: DoctorResult): void {
  for (const check of result.checks) {
    console.log(`${check.ok ? "OK" : "WARN"} ${check.detail}`);
  }
}
