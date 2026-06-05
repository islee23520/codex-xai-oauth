import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const MARKETPLACE_NAME = "linalab";
const PLUGIN_NAME = "codex-xai-oauth";

type MarketplacePlugin = {
  readonly category?: string;
  readonly name: string;
  readonly policy?: Record<string, unknown>;
  readonly source: {
    readonly path: string;
    readonly source: "local";
  };
};

type Marketplace = {
  readonly interface?: Record<string, unknown>;
  readonly name: string;
  readonly plugins: readonly MarketplacePlugin[];
};

export type SetupOptions = {
  readonly install?: boolean;
  readonly marketplaceName?: string;
  readonly marketplaceRoot?: string;
  readonly packageRoot?: string;
};

export type SetupResult = {
  readonly installed: boolean;
  readonly marketplaceName: string;
  readonly marketplaceRoot: string;
  readonly pluginRoot: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function packageRootFromImportMeta(): string {
  const current = fileURLToPath(import.meta.url);
  let cursor = dirname(current);
  while (true) {
    if (existsSync(join(cursor, "package.json"))) {
      return cursor;
    }
    const parent = dirname(cursor);
    if (parent === cursor) {
      break;
    }
    cursor = dirname(cursor);
  }
  throw new Error("Unable to locate codex-xai-oauth package root");
}

export function defaultMarketplaceRoot(
  name: string = MARKETPLACE_NAME,
): string {
  return join(homedir(), ".codex", "local-marketplaces", name);
}

export function currentPackageRoot(): string {
  return packageRootFromImportMeta();
}

function readMarketplace(path: string, name: string): Marketplace {
  if (!existsSync(path)) {
    return {
      name,
      interface: { displayName: "Linalab Local Plugins" },
      plugins: [],
    };
  }
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isRecord(parsed) || !Array.isArray(parsed["plugins"])) {
    throw new Error(`Invalid Codex marketplace JSON: ${path}`);
  }
  const interfaceValue = parsed["interface"];
  return {
    name: typeof parsed["name"] === "string" ? parsed["name"] : name,
    ...(isRecord(interfaceValue) ? { interface: interfaceValue } : {}),
    plugins: parsed["plugins"].filter(isMarketplacePlugin),
  };
}

function isMarketplacePlugin(value: unknown): value is MarketplacePlugin {
  if (!isRecord(value) || typeof value["name"] !== "string") {
    return false;
  }
  const source = value["source"];
  return (
    isRecord(source) &&
    source["source"] === "local" &&
    typeof source["path"] === "string"
  );
}

function withPlugin(marketplace: Marketplace): Marketplace {
  const plugin: MarketplacePlugin = {
    name: PLUGIN_NAME,
    source: { source: "local", path: `./plugins/${PLUGIN_NAME}` },
    policy: {
      installation: "AVAILABLE",
      authentication: "ON_INSTALL",
    },
    category: "Productivity",
  };
  return {
    ...marketplace,
    plugins: [
      ...marketplace.plugins.filter((entry) => entry.name !== PLUGIN_NAME),
      plugin,
    ],
  };
}

function writeMarketplace(root: string, marketplace: Marketplace): void {
  const path = join(root, ".agents", "plugins", "marketplace.json");
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}.tmp`, `${JSON.stringify(marketplace, null, 2)}\n`);
  rmSync(path, { force: true });
  cpSync(`${path}.tmp`, path);
  rmSync(`${path}.tmp`, { force: true });
}

function copyPluginPackage(sourceRoot: string, pluginRoot: string): void {
  rmSync(pluginRoot, { force: true, recursive: true });
  mkdirSync(dirname(pluginRoot), { recursive: true });
  cpSync(sourceRoot, pluginRoot, {
    recursive: true,
    filter: (source) => {
      const relative = source.slice(sourceRoot.length).replace(/^\/+/, "");
      const first = relative.split("/")[0] || "";
      return (
        ![".git", ".omo", "node_modules"].includes(first) &&
        !relative.endsWith(".tgz")
      );
    },
  });
}

function runCodex(args: readonly string[]): void {
  const result = spawnSync("codex", [...args], { stdio: "inherit" });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`codex ${args.join(" ")} failed with ${result.status}`);
  }
}

function tryRunCodex(args: readonly string[]): void {
  const result = spawnSync("codex", [...args], { stdio: "inherit" });
  if (result.error) {
    throw result.error;
  }
}

function marketplaceIsRegistered(name: string, root: string): boolean {
  const result = spawnSync("codex", ["plugin", "marketplace", "list"], {
    encoding: "utf8",
  });
  if (result.error || result.status !== 0) {
    return false;
  }
  return result.stdout.includes(name) && result.stdout.includes(root);
}

export function setupCodexPlugin(options: SetupOptions = {}): SetupResult {
  const marketplaceName = options.marketplaceName || MARKETPLACE_NAME;
  const marketplaceRoot = resolve(
    options.marketplaceRoot || defaultMarketplaceRoot(marketplaceName),
  );
  const sourceRoot = resolve(options.packageRoot || currentPackageRoot());
  const pluginRoot = join(marketplaceRoot, "plugins", PLUGIN_NAME);
  const marketplacePath = join(
    marketplaceRoot,
    ".agents",
    "plugins",
    "marketplace.json",
  );

  copyPluginPackage(sourceRoot, pluginRoot);
  writeMarketplace(
    marketplaceRoot,
    withPlugin(readMarketplace(marketplacePath, marketplaceName)),
  );

  if (!marketplaceIsRegistered(marketplaceName, marketplaceRoot)) {
    runCodex(["plugin", "marketplace", "add", marketplaceRoot]);
  }
  if (options.install !== false) {
    tryRunCodex(["plugin", "remove", `${PLUGIN_NAME}@${marketplaceName}`]);
    runCodex(["plugin", "add", `${PLUGIN_NAME}@${marketplaceName}`]);
  }

  return {
    installed: options.install !== false,
    marketplaceName,
    marketplaceRoot,
    pluginRoot,
  };
}
