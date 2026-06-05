import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

export type ImagePayload = {
  readonly b64_json?: string;
  readonly mime_type?: string;
  readonly url?: string;
};

export type ImageGenerationWithData = {
  readonly data?: readonly ImagePayload[];
  readonly [key: string]: unknown;
};

export type SavedImageArtifact = {
  readonly index: number;
  readonly mime_type: string;
  readonly path: string;
  readonly source: "base64" | "url";
  readonly status: "saved";
  readonly url?: string;
};

export type RemoteImageArtifact = {
  readonly error: string;
  readonly index: number;
  readonly source: "url";
  readonly status: "remote";
  readonly url: string;
};

export type ImageArtifact = SavedImageArtifact | RemoteImageArtifact;

export type ImageArtifactGenerationResult = ImageGenerationWithData & {
  readonly artifacts: readonly ImageArtifact[];
};

export async function artifactImageGenerationResult(
  result: ImageGenerationWithData,
  options: {
    readonly artifactDir: string;
    readonly fetchImage?: (url: string) => Promise<Response>;
  },
): Promise<ImageArtifactGenerationResult> {
  const artifacts: ImageArtifact[] = [];
  const images = result.data ?? [];
  for (let index = 0; index < images.length; index += 1) {
    const image = images[index];
    if (!image) {
      continue;
    }
    const artifact = await imageArtifactForPayload(image, index, options);
    if (artifact) {
      artifacts.push(artifact);
    }
  }
  return { ...result, artifacts };
}

async function imageArtifactForPayload(
  image: ImagePayload,
  index: number,
  options: {
    readonly artifactDir: string;
    readonly fetchImage?: (url: string) => Promise<Response>;
  },
): Promise<ImageArtifact | undefined> {
  if (image.b64_json) {
    const mimeType = image.mime_type ?? "image/png";
    const path = artifactPath(options.artifactDir, index, mimeType);
    await writeArtifact(path, Buffer.from(image.b64_json, "base64"));
    return {
      index,
      mime_type: mimeType,
      path,
      source: "base64",
      status: "saved",
    };
  }
  if (!image.url) {
    return undefined;
  }
  return downloadImageArtifact({ ...image, url: image.url }, index, options);
}

async function downloadImageArtifact(
  image: ImagePayload & { readonly url: string },
  index: number,
  options: {
    readonly artifactDir: string;
    readonly fetchImage?: (url: string) => Promise<Response>;
  },
): Promise<ImageArtifact> {
  try {
    const response = await (options.fetchImage ?? fetch)(image.url);
    if (!response.ok) {
      throw new Error(`download failed with status ${response.status}`);
    }
    const mimeType =
      image.mime_type ?? response.headers.get("content-type") ?? "image/png";
    const path = artifactPath(options.artifactDir, index, mimeType);
    await writeArtifact(path, Buffer.from(await response.arrayBuffer()));
    return {
      index,
      mime_type: mimeType,
      path,
      source: "url",
      status: "saved",
      url: image.url,
    };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : String(error),
      index,
      source: "url",
      status: "remote",
      url: image.url,
    };
  }
}

async function writeArtifact(path: string, bytes: Buffer): Promise<void> {
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, bytes);
}

function artifactPath(
  artifactDir: string,
  index: number,
  mimeType: string,
): string {
  return join(artifactDir, `image-${index + 1}.${extensionForMime(mimeType)}`);
}

function extensionForMime(mimeType: string): "jpg" | "png" {
  return mimeType.includes("jpeg") || mimeType.includes("jpg") ? "jpg" : "png";
}
