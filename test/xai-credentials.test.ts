import { strictEqual } from "node:assert";
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, test } from "node:test";
import {
  authPath,
  beginOAuth,
  buildAuthorizeUrl,
  credentialStatus,
  defaultAuthPath,
  grokAuthPath,
  readGrokStoredAuth,
  readStoredAuth,
  writeStoredAuth,
} from "../src/xai/index.js";
import {
  authFixture,
  cleanupEnv,
  getText,
  useTempAuthFile,
} from "./helpers.js";

afterEach(cleanupEnv);

describe("xAI credentials", () => {
  test("Given default auth path When no package override is set Then shared Grok auth path is used", () => {
    const dir = useTempAuthFile();
    delete process.env["CODEX_XAI_OAUTH_AUTH_FILE"];
    process.env["CODEX_XAI_OAUTH_GROK_AUTH_FILE"] = join(
      dir,
      ".grok",
      "auth.json",
    );

    strictEqual(authPath(), process.env["CODEX_XAI_OAUTH_GROK_AUTH_FILE"]);
  });

  test("Given an API key When status is checked Then the key is not exposed", async () => {
    useTempAuthFile();
    process.env["XAI_API_KEY"] = "xai-secret";

    const status = await credentialStatus();

    strictEqual(status.success, true);
    if (!status.success) {
      throw new Error("expected successful xAI status");
    }
    strictEqual(status.credential_source, "xai");
    strictEqual(JSON.stringify(status).includes("xai-secret"), false);
  });

  test("Given login writes shared Grok auth When status is checked Then the shared auth is used", async () => {
    const dir = useTempAuthFile();
    delete process.env["CODEX_XAI_OAUTH_AUTH_FILE"];
    process.env["CODEX_XAI_OAUTH_GROK_AUTH_FILE"] = join(
      dir,
      ".grok",
      "auth.json",
    );

    writeStoredAuth(authFixture());

    const grokStored = readGrokStoredAuth();
    const status = await credentialStatus();

    strictEqual(grokStored?.access, "oauth-access");
    strictEqual(status.success, true);
    if (!status.success) {
      throw new Error("expected successful xAI status");
    }
    strictEqual(status.credential_source, "grok-oauth");
    strictEqual(JSON.stringify(status).includes("oauth-access"), false);
    strictEqual(JSON.stringify(status).includes("oauth-refresh"), false);
  });

  test("Given stored OAuth When auth is written Then file permissions are private", () => {
    useTempAuthFile();

    writeStoredAuth(authFixture());
    const stored = readStoredAuth();
    const mode = statSync(authPath()).mode & 0o777;

    strictEqual(stored?.access, "oauth-access");
    strictEqual(mode, 0o600);
  });

  test("Given default Grok auth When status is checked Then ~/.grok auth is used without exposing tokens", async () => {
    const dir = useTempAuthFile();
    delete process.env["CODEX_XAI_OAUTH_AUTH_FILE"];
    process.env["XDG_CONFIG_HOME"] = join(dir, "config");
    process.env["CODEX_XAI_OAUTH_GROK_AUTH_FILE"] = join(
      dir,
      ".grok",
      "auth.json",
    );
    mkdirSync(join(dir, ".grok"), { recursive: true });
    writeFileSync(
      process.env["CODEX_XAI_OAUTH_GROK_AUTH_FILE"],
      JSON.stringify({
        "https://auth.x.ai::b1a00492-073a-47ea-816f-4c329264a828": {
          auth_mode: "oidc",
          expires_at: "2099-01-01T00:00:00.000000Z",
          key: "grok-access-token",
          oidc_client_id: "b1a00492-073a-47ea-816f-4c329264a828",
          oidc_issuer: "https://auth.x.ai",
          refresh_token: "grok-refresh-token",
        },
      }),
    );

    const status = await credentialStatus();

    strictEqual(status.success, true);
    if (!status.success) {
      throw new Error("expected successful xAI status");
    }
    strictEqual(status.credential_source, "grok-oauth");
    strictEqual(status.oauth_file_present, true);
    strictEqual(JSON.stringify(status).includes("grok-access-token"), false);
    strictEqual(JSON.stringify(status).includes("grok-refresh-token"), false);
  });

  test("Given package OAuth and Grok auth When status is checked Then shared Grok auth wins", async () => {
    const dir = useTempAuthFile();
    delete process.env["CODEX_XAI_OAUTH_AUTH_FILE"];
    process.env["XDG_CONFIG_HOME"] = join(dir, "config");
    process.env["CODEX_XAI_OAUTH_GROK_AUTH_FILE"] = join(
      dir,
      ".grok",
      "auth.json",
    );
    mkdirSync(join(dir, ".grok"), { recursive: true });
    mkdirSync(join(dir, "config", "codex-xai-oauth"), { recursive: true });
    writeFileSync(
      defaultAuthPath(),
      JSON.stringify(authFixture({ access: "legacy-access" })),
    );
    writeFileSync(
      grokAuthPath(),
      JSON.stringify({
        "https://auth.x.ai::b1a00492-073a-47ea-816f-4c329264a828": {
          auth_mode: "oidc",
          expires_at: "2099-01-01T00:00:00.000000Z",
          key: "grok-access-token",
          oidc_client_id: "b1a00492-073a-47ea-816f-4c329264a828",
          oidc_issuer: "https://auth.x.ai",
          refresh_token: "grok-refresh-token",
        },
      }),
    );

    const stored = readStoredAuth();
    const status = await credentialStatus();

    strictEqual(stored?.access, "grok-access-token");
    strictEqual(status.success, true);
    if (!status.success) {
      throw new Error("expected successful xAI status");
    }
    strictEqual(status.credential_source, "grok-oauth");
  });

  test("Given OAuth params When authorize URL is built Then xAI client metadata is present", () => {
    const url = new URL(
      buildAuthorizeUrl({
        authorizationEndpoint: "https://auth.x.ai/oauth2/authorize",
        challenge: "challenge",
        nonce: "nonce",
        redirectUri: "http://127.0.0.1:56121/callback",
        state: "state",
      }),
    );

    strictEqual(
      url.searchParams.get("client_id"),
      "b1a00492-073a-47ea-816f-4c329264a828",
    );
    strictEqual(url.searchParams.get("code_challenge_method"), "S256");
    strictEqual(url.searchParams.get("referrer"), "codex");
  });

  test("Given browser OAuth callback When login completes Then OAuth credentials are saved", async () => {
    useTempAuthFile();
    let tokenRequestBody = "";
    const fetchMock: typeof fetch = async (url, init) => {
      const urlText = String(url);
      if (urlText.includes(".well-known/openid-configuration")) {
        return new Response(
          JSON.stringify({
            authorization_endpoint: "https://auth.x.ai/oauth2/authorize",
            token_endpoint: "https://auth.x.ai/oauth2/token",
          }),
          { headers: { "content-type": "application/json" } },
        );
      }
      tokenRequestBody =
        url instanceof Request ? await url.text() : String(init?.body ?? "");
      return new Response(
        JSON.stringify({
          access_token: "oauth-access",
          refresh_token: "oauth-refresh",
          expires_in: 3600,
          token_type: "Bearer",
        }),
        { headers: { "content-type": "application/json" } },
      );
    };
    globalThis.fetch = fetchMock;

    const flow = await beginOAuth({ port: 0 });
    const callbackUrl = new URL(flow.redirectUri);
    callbackUrl.searchParams.set("code", "code-123");
    callbackUrl.searchParams.set("state", flow.state);
    await getText(callbackUrl.toString());
    const auth = await flow.complete();

    strictEqual(auth.access, "oauth-access");
    strictEqual(readStoredAuth()?.refresh, "oauth-refresh");
    strictEqual(
      tokenRequestBody.includes("grant_type=authorization_code"),
      true,
    );
  });
});
