import type { ChildProcess } from "node:child_process";
import { spawn } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { cleanupOAuthServers } from "./cli-setup-oauth-server.js";

const tempDirs: string[] = [];
const outputs = new WeakMap<
  ChildProcess,
  { readonly stderr: () => string; readonly stdout: () => string }
>();

export async function cleanupCliSetupFixtures(): Promise<void> {
  await cleanupOAuthServers();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { force: true, recursive: true });
    }
  }
}

export function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

export function fakeCodexPath(workspace: string): string {
  const bin = join(workspace, "bin");
  const codex = join(bin, "codex");
  mkdirSync(bin, { recursive: true });
  writeFileSync(
    codex,
    "#!/bin/sh\ncase \"$*\" in\n  'plugin marketplace list') exit 0 ;;\n  'plugin marketplace add '*) exit 0 ;;\n  'plugin remove '*) exit 0 ;;\n  'plugin add '*) exit 0 ;;\n  *) exit 0 ;;\nesac\n",
  );
  chmodSync(codex, 0o755);
  return `${bin}${delimiter}${process.env["PATH"] || ""}`;
}

export function spawnSetup(
  workspace: string,
  path: string,
  authFile: string,
  args: readonly string[],
  extraEnv: Record<string, string> = {},
): ChildProcess {
  const child = spawn(
    process.execPath,
    ["--import", "tsx", join(process.cwd(), "src/cli.ts"), ...args],
    {
      env: {
        ...process.env,
        ...extraEnv,
        CODEX_XAI_OAUTH_AUTH_FILE: authFile,
        CODEX_XAI_OAUTH_CODEX_CONFIG_FILE: join(workspace, "codex.toml"),
        CODEX_XAI_OAUTH_REDIRECT_PORT: "0",
        HOME: workspace,
        PATH: path,
        XDG_CONFIG_HOME: join(workspace, ".config"),
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  captureOutput(child);
  return child;
}

export async function runSetup(
  workspace: string,
  path: string,
  authFile: string,
  args: readonly string[],
  extraEnv: Record<string, string> = {},
): Promise<{
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}> {
  const child = spawnSetup(workspace, path, authFile, args, extraEnv);
  return waitForExit(child);
}

export async function waitForOAuthUrl(child: ChildProcess): Promise<string> {
  const output = await waitForStdout(child, "Open this xAI OAuth URL:");
  const match = output.match(/https?:\/\/\S+/);
  if (!match) {
    throw new Error(`expected OAuth URL in output: ${output}`);
  }
  return match[0];
}

export async function waitForExit(child: ChildProcess): Promise<{
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}> {
  let stdout = "";
  let stderr = "";
  const output = outputs.get(child);
  if (!output) {
    child.stdout?.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
  }
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code) =>
      resolve({
        code,
        stderr: output ? output.stderr() : stderr,
        stdout: output ? output.stdout() : stdout,
      }),
    );
  });
}

async function waitForStdout(
  child: ChildProcess,
  pattern: string,
): Promise<string> {
  const output = outputs.get(child);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () =>
        reject(
          new Error(
            `timed out waiting for ${pattern}: ${output?.stdout() || ""}`,
          ),
        ),
      5000,
    );
    if (output?.stdout().includes(pattern)) {
      clearTimeout(timer);
      resolve(output.stdout());
      return;
    }
    child.stdout?.on("data", (chunk: Buffer) => {
      const stdout = output ? output.stdout() : chunk.toString("utf8");
      if (stdout.includes(pattern)) {
        clearTimeout(timer);
        resolve(stdout);
      }
    });
    child.once("exit", () => {
      clearTimeout(timer);
      reject(
        new Error(
          `process exited before ${pattern}: ${output?.stdout() || ""}`,
        ),
      );
    });
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

function captureOutput(child: ChildProcess): void {
  let stdout = "";
  let stderr = "";
  child.stdout?.on("data", (chunk: Buffer) => {
    stdout += chunk.toString("utf8");
  });
  child.stderr?.on("data", (chunk: Buffer) => {
    stderr += chunk.toString("utf8");
  });
  outputs.set(child, {
    stderr: () => stderr,
    stdout: () => stdout,
  });
}
