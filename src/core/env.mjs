import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = process.env.YT_AUTOMATION_ROOT
  ? path.resolve(process.env.YT_AUTOMATION_ROOT)
  : path.resolve(__dirname, "../..");

export function loadDotEnv() {
  const envPath = path.join(ROOT_DIR, ".env");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

export function readJson(relPath, fallback = null) {
  const full = path.isAbsolute(relPath) ? relPath : path.join(ROOT_DIR, relPath);
  if (!fs.existsSync(full)) return fallback;
  return JSON.parse(fs.readFileSync(full, "utf8"));
}

export function writeJson(relPath, data) {
  const full = path.isAbsolute(relPath) ? relPath : path.join(ROOT_DIR, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, JSON.stringify(data, null, 2) + "\n", "utf8");
}

export function getSettings() {
  return readJson("config/settings.json", {});
}

export function todayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}
