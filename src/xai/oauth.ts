import { createHash, randomBytes } from "node:crypto";
import ky from "ky";
import {
  USER_AGENT,
  XAI_OAUTH_AUTHORIZE_URL,
  XAI_OAUTH_CLIENT_ID,
  XAI_OAUTH_DEVICE_AUTHORIZATION_URL,
  XAI_OAUTH_DISCOVERY_URL,
  XAI_OAUTH_SCOPE,
  XAI_OAUTH_TOKEN_URL,
} from "./constants.js";
import { stringField } from "./guards.js";
import { oauthExpiry } from "./storage.js";
import type { StoredAuth, TokenPayload } from "./types.js";

type Discovery = {
  readonly authorization_endpoint: string;
  readonly device_authorization_endpoint?: string;
  readonly token_endpoint: string;
};

export function pkcePair(): {
  readonly challenge: string;
  readonly verifier: string;
} {
  const verifier = randomBytes(32).toString("base64url");
  return {
    verifier,
    challenge: createHash("sha256").update(verifier).digest("base64url"),
  };
}

export function buildAuthorizeUrl(args: {
  readonly authorizationEndpoint: string;
  readonly challenge: string;
  readonly nonce: string;
  readonly redirectUri: string;
  readonly state: string;
}): string {
  const url = new URL(args.authorizationEndpoint);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", XAI_OAUTH_CLIENT_ID);
  url.searchParams.set("redirect_uri", args.redirectUri);
  url.searchParams.set("scope", XAI_OAUTH_SCOPE);
  url.searchParams.set("code_challenge", args.challenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("state", args.state);
  url.searchParams.set("nonce", args.nonce);
  url.searchParams.set("plan", "generic");
  url.searchParams.set("referrer", "codex");
  return url.toString();
}

function allowInsecureDiscovery(): boolean {
  return process.env["CODEX_XAI_OAUTH_ALLOW_INSECURE_DISCOVERY"] === "1";
}

function discoveryUrl(): string {
  const value = process.env["CODEX_XAI_OAUTH_DISCOVERY_URL"];
  if (!value) {
    return XAI_OAUTH_DISCOVERY_URL;
  }
  return endpointFrom(value, XAI_OAUTH_DISCOVERY_URL, {
    allowInsecure: allowInsecureDiscovery(),
  });
}

function endpointFrom(
  value: string | undefined,
  fallback: string,
  options: { readonly allowInsecure?: boolean } = {},
): string {
  if (!value) {
    return fallback;
  }
  const parsed = new URL(value);
  const host = parsed.hostname.toLowerCase();
  if (
    options.allowInsecure === true &&
    (host === "127.0.0.1" || host === "localhost")
  ) {
    return value;
  }
  if (
    parsed.protocol !== "https:" ||
    (host !== "x.ai" && !host.endsWith(".x.ai"))
  ) {
    throw new Error(
      `xAI OAuth discovery returned unexpected endpoint: ${value}`,
    );
  }
  return value;
}

export async function discoverXaiOAuth(): Promise<Discovery> {
  const allowInsecure = allowInsecureDiscovery();
  const data = await ky
    .get(discoveryUrl(), {
      headers: { Accept: "application/json", "User-Agent": USER_AGENT },
      timeout: 30_000,
    })
    .json<Record<string, unknown>>();
  return {
    authorization_endpoint: endpointFrom(
      stringField(data, "authorization_endpoint"),
      XAI_OAUTH_AUTHORIZE_URL,
      { allowInsecure },
    ),
    device_authorization_endpoint: endpointFrom(
      stringField(data, "device_authorization_endpoint"),
      XAI_OAUTH_DEVICE_AUTHORIZATION_URL,
      { allowInsecure },
    ),
    token_endpoint: endpointFrom(
      stringField(data, "token_endpoint"),
      XAI_OAUTH_TOKEN_URL,
      { allowInsecure },
    ),
  };
}

export async function refreshAccessToken(
  refreshToken: string,
  tokenEndpoint: string,
): Promise<TokenPayload> {
  return ky
    .post(tokenEndpoint, {
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: XAI_OAUTH_CLIENT_ID,
        refresh_token: refreshToken,
      }),
      headers: { Accept: "application/json", "User-Agent": USER_AGENT },
      timeout: 30_000,
    })
    .json<TokenPayload>();
}

export async function exchangeCodeForToken(input: {
  readonly code: string;
  readonly redirectUri: string;
  readonly tokenEndpoint: string;
  readonly verifier: string;
}): Promise<StoredAuth> {
  const token = await ky
    .post(input.tokenEndpoint, {
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: XAI_OAUTH_CLIENT_ID,
        code: input.code,
        redirect_uri: input.redirectUri,
        code_verifier: input.verifier,
      }),
      headers: { Accept: "application/json", "User-Agent": USER_AGENT },
      timeout: 30_000,
    })
    .json<TokenPayload>();
  return storedAuthFromToken(token, input.tokenEndpoint);
}

export function storedAuthFromToken(
  token: TokenPayload,
  tokenEndpoint: string,
): StoredAuth {
  if (!token.access_token || !token.refresh_token) {
    throw new Error("xAI token response did not include access/refresh tokens");
  }
  return {
    provider: "xai-oauth",
    access: token.access_token,
    refresh: token.refresh_token,
    expires: oauthExpiry(token.expires_in),
    tokenEndpoint,
    tokenType: token.token_type || "Bearer",
  };
}
