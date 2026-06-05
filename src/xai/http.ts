import ky from "ky";
import { USER_AGENT } from "./constants.js";
import { resolveXaiCredentials } from "./credentials.js";

const TRAILING_SLASH = /\/$/;

export async function xaiRequest(
  path: string,
  options: {
    readonly body?: Record<string, unknown>;
    readonly headers?: Record<string, string>;
    readonly method: "GET" | "POST";
    readonly timeoutMs?: number;
  },
): Promise<Response> {
  const creds = await resolveXaiCredentials();
  const url = `${creds.baseUrl.replace(TRAILING_SLASH, "")}${path}`;
  return ky(url, {
    method: options.method,
    json: options.body,
    headers: {
      Authorization: `Bearer ${creds.apiKey}`,
      "User-Agent": USER_AGENT,
      ...options.headers,
    },
    timeout: options.timeoutMs || 180_000,
  });
}
