import { randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import {
  XAI_REDIRECT_HOST,
  XAI_REDIRECT_PATH,
  XAI_REDIRECT_PORT,
} from "./constants.js";
import {
  buildAuthorizeUrl,
  discoverXaiOAuth,
  exchangeCodeForToken,
  pkcePair,
} from "./oauth.js";
import { writeStoredAuth } from "./storage.js";
import type { StoredAuth } from "./types.js";

type CallbackResult = {
  readonly code?: string;
  readonly error?: string;
  readonly error_description?: string;
  readonly state?: string;
};

function callbackHtml(title: string, body: string): string {
  return `<!doctype html><html><head><title>${title}</title></head><body><h1>${title}</h1><p>${body}</p></body></html>`;
}

function configuredRedirectPort(): number | undefined {
  const value = process.env["CODEX_XAI_OAUTH_REDIRECT_PORT"];
  if (!value) {
    return undefined;
  }
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    throw new Error("CODEX_XAI_OAUTH_REDIRECT_PORT must be a valid TCP port");
  }
  return port;
}

export async function startCallbackServer(
  options: { readonly port?: number } = {},
): Promise<{
  readonly close: () => Promise<void>;
  readonly redirectUri: string;
  readonly waitForCallback: () => Promise<CallbackResult>;
}> {
  let server: Server | undefined;
  let resolveCallback: (result: CallbackResult) => void = () => undefined;
  const callback = new Promise<CallbackResult>((resolve) => {
    resolveCallback = resolve;
  });
  await new Promise<void>((resolve, reject) => {
    server = createServer((request, response) => {
      const url = new URL(request.url || "/", `http://${XAI_REDIRECT_HOST}`);
      if (url.pathname !== XAI_REDIRECT_PATH) {
        response.writeHead(404, { "Content-Type": "text/plain" });
        response.end("Not found");
        return;
      }
      const result: CallbackResult = {
        ...(url.searchParams.get("code")
          ? { code: String(url.searchParams.get("code")) }
          : {}),
        ...(url.searchParams.get("state")
          ? { state: String(url.searchParams.get("state")) }
          : {}),
        ...(url.searchParams.get("error")
          ? { error: String(url.searchParams.get("error")) }
          : {}),
        ...(url.searchParams.get("error_description")
          ? {
              error_description: String(
                url.searchParams.get("error_description"),
              ),
            }
          : {}),
      };
      resolveCallback(result);
      const hasError = Boolean(result.error);
      response.writeHead(hasError ? 400 : 200, {
        "Content-Type": "text/html; charset=utf-8",
      });
      response.end(
        hasError
          ? callbackHtml(
              "xAI OAuth Failed",
              result.error_description || result.error || "Unknown error",
            )
          : callbackHtml(
              "xAI OAuth Complete",
              "You can close this window and return to Codex.",
            ),
      );
    });
    server.once("error", reject);
    server.listen(options.port ?? XAI_REDIRECT_PORT, XAI_REDIRECT_HOST, () =>
      resolve(),
    );
  });
  const address = server?.address();
  const port =
    typeof address === "object" && address ? address.port : XAI_REDIRECT_PORT;
  return {
    redirectUri: `http://${XAI_REDIRECT_HOST}:${port}${XAI_REDIRECT_PATH}`,
    waitForCallback: () => callback,
    close: async () => {
      if (!server) {
        return;
      }
      await new Promise<void>((resolve, reject) => {
        server?.close((error) => (error ? reject(error) : resolve()));
      });
    },
  };
}

export async function beginOAuth(
  options: { readonly port?: number } = {},
): Promise<{
  readonly complete: () => Promise<StoredAuth>;
  readonly redirectUri: string;
  readonly state: string;
  readonly url: string;
}> {
  const discovery = await discoverXaiOAuth();
  const configuredPort =
    typeof options.port === "number" ? options.port : configuredRedirectPort();
  const callback = await startCallbackServer(
    typeof configuredPort === "number" ? { port: configuredPort } : {},
  );
  const state = randomBytes(16).toString("base64url");
  const nonce = randomBytes(32).toString("base64url");
  const { challenge, verifier } = pkcePair();
  return {
    redirectUri: callback.redirectUri,
    state,
    url: buildAuthorizeUrl({
      authorizationEndpoint: discovery.authorization_endpoint,
      challenge,
      nonce,
      redirectUri: callback.redirectUri,
      state,
    }),
    complete: async () => {
      try {
        const result = await callback.waitForCallback();
        if (result.error) {
          throw new Error(result.error_description || result.error);
        }
        if (!result.code || result.state !== state) {
          throw new Error("Invalid xAI OAuth callback");
        }
        const auth = await exchangeCodeForToken({
          code: result.code,
          redirectUri: callback.redirectUri,
          tokenEndpoint: discovery.token_endpoint,
          verifier,
        });
        writeStoredAuth(auth);
        return auth;
      } finally {
        await callback.close();
      }
    },
  };
}
