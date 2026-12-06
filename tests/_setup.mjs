// Isolate tests from real state/, queue/ and logs/. Must be imported FIRST.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "yt-auto-test-"));
fs.cpSync(path.join(repoRoot, "config"), path.join(tmp, "config"), { recursive: true });
process.env.YT_AUTOMATION_ROOT = tmp;
process.env.KILL_SWITCH = "false";
