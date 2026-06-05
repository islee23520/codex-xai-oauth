import ky from "ky";
import {
  USER_AGENT,
  XAI_OAUTH_CLIENT_ID,
  XAI_OAUTH_DEVICE_AUTHORIZATION_URL,
  XAI_OAUTH_SCOPE,
} from "./constants.js";
import { numberField, stringField } from "./guards.js";
import { discoverXaiOAuth, storedAuthFromToken } from "./oauth.js";
import { writeStoredAuth } from "./storage.js";
import type { DeviceCodeResponse, StoredAuth, TokenPayload } from "./types.js";

const DEVICE_GRANT = "urn:ietf:params:oauth:grant-type:device_code";

export async function requestDeviceCode(
  endpoint: string,
): Promise<DeviceCodeResponse> {
  const data = await ky
    .post(endpoint, {
      body: new URLSearchParams({
        client_id: XAI_OAUTH_CLIENT_ID,
        scope: XAI_OAUTH_SCOPE,
      }),
      headers: { Accept: "application/json", "User-Agent": USER_AGENT },
      timeout: 30_000,
    })
    .json<Record<string, unknown>>();
  const deviceCode = stringField(data, "device_code");
  const userCode = stringField(data, "user_code");
  const verificationUri = stringField(data, "verification_uri");
  const expiresIn = numberField(data, "expires_in");
  const interval = numberField(data, "interval");
  const completeUri = stringField(data, "verification_uri_complete");
  if (!deviceCode || !userCode || !verificationUri) {
    throw new Error("xAI device code response is missing required fields");
  }
  return {
    device_code: deviceCode,
    user_code: userCode,
    verification_uri: verificationUri,
    ...(expiresIn ? { expires_in: expiresIn } : {}),
    ...(interval ? { interval } : {}),
    ...(completeUri ? { verification_uri_complete: completeUri } : {}),
  };
}

export async function pollDeviceToken(
  device: DeviceCodeResponse,
  tokenEndpoint: string,
): Promise<TokenPayload> {
  const expiresMs = Math.max(1, device.expires_in || 300) * 1000;
  const deadline = Date.now() + expiresMs;
  let intervalMs = Math.max(1, device.interval || 5) * 1000;
  while (Date.now() < deadline) {
    const response = await ky.post(tokenEndpoint, {
      body: new URLSearchParams({
        grant_type: DEVICE_GRANT,
        client_id: XAI_OAUTH_CLIENT_ID,
        device_code: device.device_code,
      }),
      headers: { Accept: "application/json", "User-Agent": USER_AGENT },
      retry: 0,
      throwHttpErrors: false,
      timeout: 30_000,
    });
    if (response.ok) {
      return response.json<TokenPayload>();
    }
    const body = await response.json<Record<string, unknown>>();
    const error = stringField(body, "error");
    if (error === "authorization_pending") {
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
      continue;
    }
    if (error === "slow_down") {
      intervalMs += 5000;
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
      continue;
    }
    throw new Error(
      `xAI device authorization failed: ${error || response.status}`,
    );
  }
  throw new Error("xAI device authorization timed out");
}

export async function beginDeviceOAuth(): Promise<{
  readonly complete: () => Promise<StoredAuth>;
  readonly instructions: string;
  readonly url: string;
}> {
  const discovery = await discoverXaiOAuth();
  const endpoint =
    discovery.device_authorization_endpoint ||
    XAI_OAUTH_DEVICE_AUTHORIZATION_URL;
  const device = await requestDeviceCode(endpoint);
  return {
    url: device.verification_uri_complete || device.verification_uri,
    instructions: `Open ${device.verification_uri} and enter code: ${device.user_code}`,
    complete: async () => {
      const token = await pollDeviceToken(device, discovery.token_endpoint);
      const auth = storedAuthFromToken(token, discovery.token_endpoint);
      writeStoredAuth(auth);
      return auth;
    },
  };
}
