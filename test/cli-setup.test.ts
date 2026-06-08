import { deepStrictEqual, strictEqual } from "node:assert";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, test } from "node:test";
import {
  cleanupCliSetupFixtures,
  fakeCodexPath,
  runSetup,
  spawnSetup,
  tempDir,
  waitForExit,
  waitForOAuthUrl,
} from "./cli-setup-helpers.js";
import {
  startBrowserOAuthServer,
  startDeviceOAuthServer,
} from "./cli-setup-oauth-server.js";
import { authFixture } from "./helpers.js";

afterEach(async () => {
  await cleanupCliSetupFixtures();
});

describe("setup CLI auth handoff", () => {
  test("Given missing credentials When setup runs Then browser OAuth completes interactively", async () => {
    const workspace = tempDir("codex-xai-setup-browser-");
    const authFile = join(workspace, "auth.json");
    const path = fakeCodexPath(workspace);
    const oauth = await startBrowserOAuthServer();
    const child = spawnSetup(
      workspace,
      path,
      authFile,
      ["setup", "--no-install", "--no-browser"],
      {
        CODEX_XAI_OAUTH_DISCOVERY_URL: oauth.discoveryUrl,
        CODEX_XAI_OAUTH_ALLOW_INSECURE_DISCOVERY: "1",
      },
    );
    try {
      const url = await waitForOAuthUrl(child);
      const parsed = new URL(url);
      const redirectUri = parsed.searchParams.get("redirect_uri");
      const state = parsed.searchParams.get("state");
      if (!redirectUri || !state) {
        throw new Error("expected redirect_uri and state");
      }
      await fetch(`${redirectUri}?code=setup-code&state=${state}`);
      const result = await waitForExit(child);

      strictEqual(result.code, 0);
      strictEqual(result.stdout.includes("Open this xAI OAuth URL:"), true);
      strictEqual(result.stdout.includes("Saved xAI OAuth token"), true);
      strictEqual(
        JSON.parse(readFileSync(authFile, "utf8")).access,
        "oauth-access",
      );
      deepStrictEqual(oauth.tokenGrantTypes, ["authorization_code"]);
    } finally {
      child.kill();
    }
  });

  test("Given existing credentials When setup runs Then OAuth is skipped", async () => {
    const workspace = tempDir("codex-xai-setup-existing-");
    const authFile = join(workspace, "auth.json");
    writeFileSync(authFile, JSON.stringify(authFixture()));
    const result = await runSetup(
      workspace,
      fakeCodexPath(workspace),
      authFile,
      ["setup", "--no-install", "--no-browser"],
    );

    strictEqual(result.code, 0);
    strictEqual(
      result.stdout.includes("xAI credentials already configured."),
      true,
    );
    strictEqual(result.stdout.includes("Open this xAI OAuth URL:"), false);
  });

  test("Given setup device option When credentials are missing Then device OAuth completes", async () => {
    const workspace = tempDir("codex-xai-setup-device-");
    const authFile = join(workspace, "auth.json");
    const oauth = await startDeviceOAuthServer();
    const result = await runSetup(
      workspace,
      fakeCodexPath(workspace),
      authFile,
      ["setup", "--no-install", "--device"],
      {
        CODEX_XAI_OAUTH_ALLOW_INSECURE_DISCOVERY: "1",
        CODEX_XAI_OAUTH_DISCOVERY_URL: oauth.discoveryUrl,
      },
    );

    strictEqual(result.code, 0);
    strictEqual(result.stdout.includes("Open this xAI OAuth URL:"), true);
    strictEqual(result.stdout.includes("enter code: SETUP-CODE"), true);
    strictEqual(result.stdout.includes("synced without install"), true);
    strictEqual(
      JSON.parse(readFileSync(authFile, "utf8")).access,
      "oauth-access",
    );
    deepStrictEqual(oauth.tokenGrantTypes, [
      "urn:ietf:params:oauth:grant-type:device_code",
    ]);
  });
});
