import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

const CONFIG_FILE = "srezai.json";
const DEFAULT_API_KEY_ENV = "SREZAI_API_KEY";

export function getSrezaiConfigPath(agentDir) {
  return join(agentDir, CONFIG_FILE);
}

function isNodeError(error) {
  return error !== null && typeof error === "object" && "code" in error;
}

export async function loadSrezaiConfig(configPath) {
  let text;
  try {
    text = await readFile(configPath, "utf8");
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") return undefined;
    throw new Error(`Could not read srezAI configuration at ${configPath}: ${error instanceof Error ? error.message : String(error)}`, {
      cause: error,
    });
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`srezAI configuration at ${configPath} is not valid JSON.`, { cause: error });
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`srezAI configuration at ${configPath} must be a JSON object.`);
  }
  if (typeof parsed.apiKey !== "string" || !parsed.apiKey.trim()) {
    throw new Error(`srezAI configuration at ${configPath} must contain a non-empty "apiKey" string.`);
  }
  return { apiKey: parsed.apiKey.trim() };
}

export async function resolveSrezaiApiKey({ configPath, env = process.env } = {}) {
  const fromEnv = env[DEFAULT_API_KEY_ENV]?.trim();
  if (fromEnv) return fromEnv;
  if (!configPath) return undefined;
  const config = await loadSrezaiConfig(configPath);
  return config?.apiKey || undefined;
}

export async function saveSrezaiConfig(configPath, apiKey) {
  const normalized = String(apiKey).trim();
  if (!normalized) throw new Error("Cannot save an empty srezAI API key.");
  await mkdir(dirname(configPath), { recursive: true });
  const temporaryPath = `${configPath}.${process.pid}.${Date.now()}.tmp`;
  try {
    await writeFile(temporaryPath, `${JSON.stringify({ apiKey: normalized }, null, 2)}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });
    await rename(temporaryPath, configPath);
    if (process.platform !== "win32") await chmod(configPath, 0o600);
  } finally {
    await rm(temporaryPath, { force: true }).catch(() => undefined);
  }
}
