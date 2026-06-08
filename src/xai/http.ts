import ky from "ky";
import { USER_AGENT } from "./constants.js";
import { resolveXaiCredentials } from "./credentials.js";
import { isRecord } from "./guards.js";

const TRAILING_SLASH = /\/$/;

export class XaiHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }

  static async fromResponse(response: Response): Promise<XaiHttpError> {
    const fallback = `xAI request failed with status ${response.status}`;
    const text = await response.text();
    if (!text) {
      return new XaiHttpError(response.status, fallback);
    }
    try {
      const parsed: unknown = JSON.parse(text);
      if (isRecord(parsed)) {
        const error = parsed["error"];
        if (isRecord(error) && typeof error["message"] === "string") {
          return new XaiHttpError(response.status, error["message"]);
        }
        if (typeof parsed["message"] === "string") {
          return new XaiHttpError(response.status, parsed["message"]);
        }
      }
    } catch (parseError) {
      if (!(parseError instanceof Error)) {
        throw parseError;
      }
    }
    return new XaiHttpError(response.status, fallback);
  }
}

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
  const response = await ky(url, {
    method: options.method,
    json: options.body,
    headers: {
      Authorization: `Bearer ${creds.apiKey}`,
      "User-Agent": USER_AGENT,
      ...options.headers,
    },
    throwHttpErrors: false,
    timeout: options.timeoutMs || 180_000,
  });
  if (!response.ok) {
    throw await XaiHttpError.fromResponse(response);
  }
  return response;
}
