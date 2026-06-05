import { PACKAGE_VERSION } from "../version.js";

export const XAI_BASE_URL = "https://api.x.ai/v1";
export const XAI_OAUTH_ISSUER = "https://auth.x.ai";
export const XAI_OAUTH_AUTHORIZE_URL = `${XAI_OAUTH_ISSUER}/oauth2/authorize`;
export const XAI_OAUTH_TOKEN_URL = `${XAI_OAUTH_ISSUER}/oauth2/token`;
export const XAI_OAUTH_DEVICE_AUTHORIZATION_URL = `${XAI_OAUTH_ISSUER}/oauth2/device/code`;
export const XAI_OAUTH_DISCOVERY_URL = `${XAI_OAUTH_ISSUER}/.well-known/openid-configuration`;
export const XAI_OAUTH_CLIENT_ID = "b1a00492-073a-47ea-816f-4c329264a828";
export const XAI_OAUTH_SCOPE =
  "openid profile email offline_access grok-cli:access api:access";
export const XAI_REDIRECT_HOST = "127.0.0.1";
export const XAI_REDIRECT_PORT = 56_121;
export const XAI_REDIRECT_PATH = "/callback";
export const OPENAI_COMPAT_HOST = "127.0.0.1";
export const OPENAI_COMPAT_PORT = 8787;
export const REFRESH_SKEW_MS = 2 * 60 * 1000;
export const USER_AGENT = `codex-xai-oauth/${PACKAGE_VERSION}`;

export function xaiBaseUrl(): string {
  return process.env["XAI_BASE_URL"] || XAI_BASE_URL;
}
