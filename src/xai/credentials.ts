import {
  codexConfigPath,
  readCodexModelProviderCredentials,
} from "./codex-config.js";
import { REFRESH_SKEW_MS, xaiBaseUrl } from "./constants.js";
import { refreshAccessToken } from "./oauth.js";
import {
  accessTokenIsExpiring,
  authPath,
  oauthExpiry,
  readStoredAuth,
  writeStoredAuth,
} from "./storage.js";
import type { CredentialStatus, StoredAuth, XaiCredentials } from "./types.js";

let refreshPromise: Promise<StoredAuth> | undefined;
let refreshKey: string | undefined;

async function refreshStoredAuthSingleFlight(
  auth: StoredAuth,
): Promise<StoredAuth> {
  const key = `${authPath()}:${auth.refresh}`;
  if (!refreshPromise || refreshKey !== key) {
    refreshKey = key;
    refreshPromise = refreshAccessToken(auth.refresh, auth.tokenEndpoint)
      .then((token) => {
        if (!token.access_token) {
          throw new Error(
            "xAI refresh response did not include an access token",
          );
        }
        const refreshed: StoredAuth = {
          provider: auth.provider,
          access: token.access_token,
          refresh: token.refresh_token || auth.refresh,
          expires: oauthExpiry(token.expires_in),
          tokenEndpoint: auth.tokenEndpoint,
          tokenType: token.token_type || auth.tokenType,
        };
        writeStoredAuth(refreshed);
        return refreshed;
      })
      .finally(() => {
        refreshPromise = undefined;
        refreshKey = undefined;
      });
  }
  return refreshPromise;
}

export async function resolveXaiCredentials(): Promise<XaiCredentials> {
  const stored = readStoredAuth();
  if (stored?.access) {
    const expiresSoon =
      stored.expires - Date.now() <= REFRESH_SKEW_MS ||
      accessTokenIsExpiring(stored.access);
    const current = expiresSoon
      ? await refreshStoredAuthSingleFlight(stored)
      : stored;
    return {
      provider: current.provider,
      apiKey: current.access,
      baseUrl: xaiBaseUrl(),
    };
  }
  const apiKey = (process.env["XAI_API_KEY"] || "").trim();
  if (apiKey) {
    return { provider: "xai", apiKey, baseUrl: xaiBaseUrl() };
  }
  const codexProvider = readCodexModelProviderCredentials();
  if (codexProvider) {
    return {
      provider: "codex-model-provider",
      apiKey: codexProvider.apiKey,
      baseUrl: codexProvider.baseUrl,
    };
  }
  throw new Error(
    "xAI credentials not found. Run `codex-xai-oauth login` to write ~/.grok/auth.json, run `codex-xai-oauth login --device`, set XAI_API_KEY, or configure a Codex model provider with experimental_bearer_token.",
  );
}

export async function credentialStatus(): Promise<CredentialStatus> {
  const stored = readStoredAuth();
  try {
    const creds = await resolveXaiCredentials();
    return {
      success: true,
      credential_source: creds.provider,
      base_url: creds.baseUrl,
      auth_file: authPath(),
      ...(creds.provider === "codex-model-provider"
        ? { codex_config_file: codexConfigPath() }
        : {}),
      oauth_file_present: Boolean(stored),
    };
  } catch (error) {
    if (error instanceof Error) {
      return {
        success: false,
        error: error.message,
        auth_file: authPath(),
        codex_config_file: codexConfigPath(),
        oauth_file_present: Boolean(stored),
      };
    }
    throw error;
  }
}
