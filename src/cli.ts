#!/usr/bin/env node

import { spawn } from "node:child_process";
import { Command } from "commander";
import { printDoctor, runDoctor } from "./codex/doctor.js";
import { setupCodexPlugin } from "./codex/setup.js";
import { startOpenAiCompatServer } from "./openai-compat/server.js";
import { PACKAGE_VERSION } from "./version.js";
import {
  authPath,
  beginDeviceOAuth,
  beginOAuth,
  credentialStatus,
} from "./xai/index.js";

function openBrowser(url: string): void {
  const command = process.platform === "darwin" ? "open" : "xdg-open";
  const child = spawn(command, [url], { detached: true, stdio: "ignore" });
  child.on("error", () => undefined);
  child.unref();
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
  .action((options: { readonly install?: boolean }) => {
    const result = setupCodexPlugin(
      typeof options.install === "boolean" ? { install: options.install } : {},
    );
    console.log(`Marketplace: ${result.marketplaceName}`);
    console.log(`Marketplace root: ${result.marketplaceRoot}`);
    console.log(`Plugin root: ${result.pluginRoot}`);
    console.log(
      result.installed
        ? "Codex plugin installed."
        : "Codex plugin synced without install.",
    );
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
  .command("login")
  .description("Start xAI OAuth login and save credentials for Codex tools")
  .option("--device", "use device-code login for headless environments")
  .option("--no-browser", "print the URL without opening a browser")
  .action(
    async (options: {
      readonly browser?: boolean;
      readonly device?: boolean;
    }) => {
      try {
        const flow = options.device
          ? await beginDeviceOAuth()
          : await beginOAuth();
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
      } catch (error) {
        if (error instanceof Error) {
          console.error(error.message);
          process.exitCode = 1;
          return;
        }
        throw error;
      }
    },
  );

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
