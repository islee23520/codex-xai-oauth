export type StoredAuth = {
  readonly access: string;
  readonly expires: number;
  readonly provider: "grok-oauth" | "xai-oauth";
  readonly refresh: string;
  readonly tokenEndpoint: string;
  readonly tokenType: string;
};

export type XaiCredentials = {
  readonly apiKey: string;
  readonly baseUrl: string;
  readonly provider:
    | "codex-model-provider"
    | "grok-oauth"
    | "xai-oauth"
    | "xai";
};

export type CredentialStatus =
  | {
      readonly success: true;
      readonly auth_file: string;
      readonly base_url: string;
      readonly codex_config_file?: string;
      readonly credential_source: XaiCredentials["provider"];
      readonly oauth_file_present: boolean;
    }
  | {
      readonly success: false;
      readonly auth_file: string;
      readonly codex_config_file?: string;
      readonly error: string;
      readonly oauth_file_present: boolean;
    };

export type ReasoningEffort = "low" | "medium" | "high";

export type XaiResponseResult = {
  readonly citations: unknown;
  readonly inline_citations: readonly Record<string, unknown>[];
  readonly payload: Record<string, unknown>;
  readonly text: string;
};

export type DeviceCodeResponse = {
  readonly device_code: string;
  readonly expires_in?: number;
  readonly interval?: number;
  readonly user_code: string;
  readonly verification_uri: string;
  readonly verification_uri_complete?: string;
};

export type TokenPayload = {
  readonly access_token?: string;
  readonly expires_in?: number;
  readonly refresh_token?: string;
  readonly token_type?: string;
};

export type OpenAiChatMessage = {
  readonly content?: unknown;
  readonly role: string;
};

export type OpenAiChatCompletionRequest = {
  readonly messages?: readonly OpenAiChatMessage[];
  readonly model?: string;
  readonly stream?: boolean;
};
