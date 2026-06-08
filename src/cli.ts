#!/usr/bin/env node

import { spawn } from "node:child_process";
import { Command, InvalidArgumentError, Option } from "commander";
import { printDoctor, runDoctor } from "./codex/doctor.js";
import { setupCodexPlugin } from "./codex/setup.js";
import { startOpenAiCompatServer } from "./openai-compat/server.js";
import { PACKAGE_VERSION } from "./version.js";
import {
  authPath,
  beginDeviceOAuth,
  beginOAuth,
  credentialStatus,
  xaiImageGenerate,
  xaiImageGenerateWithArtifacts,
} from "./xai/index.js";

function openBrowser(url: string): void {
  const command = process.platform === "darwin" ? "open" : "xdg-open";
  const child = spawn(command, [url], { detached: true, stdio: "ignore" });
  child.on("error", () => undefined);
  child.unref();
}

function parseImageCount(value: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 10) {
    throw new InvalidArgumentError("expected an integer from 1 to 10");
  }
  return parsed;
}

type LoginOptions = {
  readonly browser?: boolean;
  readonly device?: boolean;
};

async function completeOAuthLogin(options: LoginOptions): Promise<void> {
  const flow = options.device ? await beginDeviceOAuth() : await beginOAuth();
  console.log(`Open this xAI OAuth URL:\n${flow.url}\n`);
  if (!options.device && options.browser !== false) {
    openBrowser(flow.url);
  }
  console.log(
    "instructions" in flow
      ? flow.instructions
      : "Complete the browser login and return to this terminal.",
  );
  const auth = await flow.complete();
  console.log(`Saved xAI OAuth token to ${authPath()}`);
  console.log(
    `Access token expires at ${new Date(auth.expires).toISOString()}`,
  );
}

function printCliError(error: unknown): void {
  if (error instanceof Error) {
    console.error(error.message);
    process.exitCode = 1;
    return;
  }
  throw error;
}

const program = new Command()
  .name("codex-xai-oauth")
  .description("xAI OAuth and MCP tool support for Codex")
  .version(PACKAGE_VERSION);

program
  .command("setup")
  .description(
    "Build/install this package into the local Codex plugin marketplace",
  )
  .option("--no-install", "only sync the local marketplace, do not install")
  .option("--device", "use device-code login for headless environments")
  .option("--no-browser", "print the URL without opening a browser")
  .action(async (options: LoginOptions & { readonly install?: boolean }) => {
    try {
      const result = setupCodexPlugin(
        typeof options.install === "boolean"
          ? { install: options.install }
          : {},
      );
      console.log(`Marketplace: ${result.marketplaceName}`);
      console.log(`Marketplace root: ${result.marketplaceRoot}`);
      console.log(`Plugin root: ${result.pluginRoot}`);
      console.log(
        result.installed
          ? "Codex plugin installed."
          : "Codex plugin synced without install.",
      );
      const status = await credentialStatus();
      if (status.success) {
        console.log("xAI credentials already configured.");
        return;
      }
      console.log("xAI credentials missing; starting login.");
      await completeOAuthLogin(options);
    } catch (error) {
      printCliError(error);
    }
  });

program
  .command("doctor")
  .description(
    "Check build, Codex plugin install, MCP registration, and credentials",
  )
  .action(async () => {
    const result = await runDoctor();
    printDoctor(result);
    if (!result.ok) {
      process.exitCode = 1;
    }
  });

program
  .command("status")
  .description("Check xAI OAuth/API-key credential availability")
  .action(async () => {
    const status = await credentialStatus();
    console.log(JSON.stringify(status, null, 2));
    if (!status.success) {
      process.exitCode = 1;
    }
  });

program
  .command("image")
  .description("Generate an image through xAI /images/generations")
  .requiredOption("--prompt <prompt>", "image prompt")
  .option("--model <model>", "image model", "grok-imagine-image")
  .option("--n <count>", "number of images to generate", parseImageCount, 1)
  .addOption(new Option("--resolution <resolution>").choices(["1k", "2k"]))
  .addOption(
    new Option("--response-format <format>").choices(["url", "b64_json"]),
  )
  .option("--size <size>", "provider-specific image size")
  .option("--artifact-dir <dir>", "save returned images into this directory")
  .action(
    async (options: {
      readonly artifactDir?: string;
      readonly model: string;
      readonly n: number;
      readonly prompt: string;
      readonly resolution?: "1k" | "2k";
      readonly responseFormat?: "url" | "b64_json";
      readonly size?: string;
    }) => {
      const args = {
        prompt: options.prompt,
        model: options.model,
        n: options.n,
        ...(options.resolution ? { resolution: options.resolution } : {}),
        ...(options.responseFormat
          ? { response_format: options.responseFormat }
          : {}),
        ...(options.size ? { size: options.size } : {}),
      };
      const result = options.artifactDir
        ? await xaiImageGenerateWithArtifacts({
            ...args,
            artifactDir: options.artifactDir,
          })
        : await xaiImageGenerate(args);
      console.log(JSON.stringify(result, null, 2));
    },
  );

program
  .command("login")
  .description(
    "Start xAI OAuth login and save credentials to the shared ~/.grok auth store",
  )
  .option("--device", "use device-code login for headless environments")
  .option("--no-browser", "print the URL without opening a browser")
  .action(async (options: LoginOptions) => {
    try {
      await completeOAuthLogin(options);
    } catch (error) {
      printCliError(error);
    }
  });

program
  .command("serve-openai")
  .description("Serve an OpenAI-compatible local /v1 API backed by xAI OAuth")
  .option("--host <host>", "host to bind", "127.0.0.1")
  .option("--port <port>", "port to bind", "8787")
  .action(async (options: { readonly host: string; readonly port: string }) => {
    const server = await startOpenAiCompatServer({
      host: options.host,
      port: Number(options.port),
    });
    console.log(
      `OpenAI-compatible xAI OAuth proxy listening at ${server.baseUrl}`,
    );
    console.log("Use this as CLIProxy openai-compatibility base-url.");
  });

program
  .command("cliproxy-config")
  .description("Print a CLIProxyAPI openai-compatibility config snippet")
  .option(
    "--base-url <url>",
    "local proxy base URL",
    "http://127.0.0.1:8787/v1",
  )
  .action((options: { readonly baseUrl: string }) => {
    console.log(`openai-compatibility:
  - name: "xai-oauth"
    prefix: "xai"
    base-url: "${options.baseUrl}"
    api-key-entries:
      - api-key: "codex-xai-oauth-local"
    models:
      - name: "grok-4.3"
      - name: "grok-imagine-image"`);
  });

await program.parseAsync();
