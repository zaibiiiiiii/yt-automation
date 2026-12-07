import fs from "node:fs";
import path from "node:path";
import { getConnectedYouTubeChannel } from "./youtube";

export class WorkflowConfigurationError extends Error {
  constructor() {
    super("GITHUB_TOKEN and GITHUB_REPO env vars are required to trigger remote runs");
    this.name = "WorkflowConfigurationError";
  }
}

function getLocalDir(): string | null {
  if (process.env.VERCEL) return null;
  const rel = process.env.AUTOMATION_DIR || "..";
  const resolved = path.resolve(/* turbopackIgnore: true */ process.cwd(), rel);
  return fs.existsSync(resolved) ? resolved : null;
}

function readJsonSafe<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
  } catch {
    return fallback;
  }
}

async function getRemoteAnalytics() {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPO;
  if (!token || !repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) return null;

  const response = await fetch(
    `https://api.github.com/repos/${repo}/contents/state/analytics_weights.json?ref=main`,
    {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
      cache: "no-store",
    }
  );
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Could not load analytics state (${response.status})`);
  const file = (await response.json()) as { content?: string; encoding?: string };
  if (file.encoding !== "base64" || !file.content) {
    throw new Error("Analytics state file has an unsupported format");
  }
  return JSON.parse(Buffer.from(file.content, "base64").toString("utf8"));
}

export async function getDashboardStatus(refreshTokenOverride?: string | null) {
  const localDir = getLocalDir();

  const guardrails = localDir
    ? readJsonSafe(path.join(localDir, "state/guardrails.json"), {
        strikes: 0,
        qaFailStreak: 0,
        apiErrorStreak: 0,
        lastAvgRetentionPct: null,
      })
    : { strikes: 0, qaFailStreak: 0, apiErrorStreak: 0, lastAvgRetentionPct: null };

  const killSwitchFlag = localDir
    ? fs.existsSync(path.join(localDir, "state/KILL_SWITCH.flag"))
    : false;

  const quota = localDir
    ? readJsonSafe(path.join(localDir, "state/quota.json"), {
        date: new Date().toISOString().slice(0, 10),
        uploadsToday: 0,
        quotaUsedToday: 0,
        repliesToday: 0,
      })
    : {
        date: new Date().toISOString().slice(0, 10),
        uploadsToday: 0,
        quotaUsedToday: 0,
        repliesToday: 0,
      };

  const analytics = localDir
    ? readJsonSafe(path.join(localDir, "state/analytics_weights.json"), null)
    : await getRemoteAnalytics();

  const queue: Array<{ videoId: string; title: string; matched: string[]; approved: boolean }> = [];
  if (localDir) {
    const qDir = path.join(localDir, "queue");
    if (fs.existsSync(qDir)) {
      for (const entry of fs.readdirSync(qDir)) {
        const revPath = path.join(qDir, entry, "review.json");
        if (fs.existsSync(revPath)) {
          const rev = readJsonSafe<{ videoId: string; title: string; matched: string[] }>(revPath, {
            videoId: entry,
            title: entry,
            matched: [],
          });
          queue.push({
            ...rev,
            approved: fs.existsSync(path.join(qDir, entry, "approved.flag")),
          });
        }
      }
    }
  }

  const recentAudits: Array<{ videoId: string; events: unknown[] }> = [];
  if (localDir) {
    const auditDir = path.join(localDir, "logs/audit");
    if (fs.existsSync(auditDir)) {
      const files = fs
        .readdirSync(auditDir)
        .filter((f) => f.endsWith(".jsonl"))
        .slice(-10);
      for (const f of files) {
        const lines = fs
          .readFileSync(path.join(auditDir, f), "utf8")
          .trim()
          .split(/\r?\n/)
          .filter(Boolean)
          .slice(-6)
          .map((l) => JSON.parse(l));
        recentAudits.push({ videoId: f.replace(/\.jsonl$/, ""), events: lines });
      }
    }
  }

  // Optional GitHub Actions recent runs + whether each run has rendered MP4 release assets
  let ghRuns: Array<{
    id: number;
    status: string;
    conclusion: string | null;
    created_at: string;
    url: string;
    hasVideo: boolean;
    failedStep?: string;
  }> = [];
  const ghToken = process.env.GITHUB_TOKEN;
  const ghRepo = process.env.GITHUB_REPO;
  const workflow = process.env.GITHUB_WORKFLOW || "yt-automation.yml";
  if (ghToken && ghRepo) {
    try {
      const [runsRes, relRes, artifactsRes] = await Promise.all([
        fetch(`https://api.github.com/repos/${ghRepo}/actions/workflows/${encodeURIComponent(workflow)}/runs?branch=main&per_page=8`, {
          headers: { Authorization: `Bearer ${ghToken}`, Accept: "application/vnd.github+json" },
          cache: "no-store",
        }),
        fetch(`https://api.github.com/repos/${ghRepo}/releases?per_page=15`, {
          headers: { Authorization: `Bearer ${ghToken}`, Accept: "application/vnd.github+json" },
          cache: "no-store",
        }),
        fetch(`https://api.github.com/repos/${ghRepo}/actions/artifacts?per_page=100`, {
          headers: { Authorization: `Bearer ${ghToken}`, Accept: "application/vnd.github+json" },
          cache: "no-store",
        }),
      ]);
      const releaseTagsWithMp4 = new Set<string>();
      if (relRes.ok) {
        const rels = (await relRes.json()) as Array<{
          tag_name: string;
          assets?: Array<{ name: string }>;
        }>;
        for (const rel of rels) {
          if (rel.assets?.some((a) => a.name.endsWith(".mp4"))) {
            releaseTagsWithMp4.add(rel.tag_name);
          }
        }
      }
      const artifactRunIds = new Set<number>();
      if (artifactsRes.ok) {
        const artifactData = (await artifactsRes.json()) as {
          artifacts?: Array<{
            name: string;
            size_in_bytes: number;
            expired: boolean;
            workflow_run?: { id?: number };
          }>;
        };
        for (const artifact of artifactData.artifacts || []) {
          if (artifact.name === "rendered-videos" && !artifact.expired && artifact.size_in_bytes > 100_000 && artifact.workflow_run?.id) {
            artifactRunIds.add(artifact.workflow_run.id);
          }
        }
      }
      if (runsRes.ok) {
        const data = (await runsRes.json()) as {
          workflow_runs?: Array<{
            id: number;
            status: string;
            conclusion: string | null;
            created_at: string;
            html_url: string;
          }>;
        };
        const runList = data.workflow_runs || [];
        const failedRuns = runList.filter((run) => run.status === "completed" && run.conclusion === "failure").slice(0, 3);
        const failureSteps = new Map<number, string>();
        await Promise.all(failedRuns.map(async (run) => {
          try {
            const jobsRes = await fetch(`https://api.github.com/repos/${ghRepo}/actions/runs/${run.id}/jobs?per_page=20`, {
              headers: { Authorization: `Bearer ${ghToken}`, Accept: "application/vnd.github+json" },
              cache: "no-store",
            });
            if (!jobsRes.ok) return;
            const jobsData = (await jobsRes.json()) as {
              jobs?: Array<{ conclusion?: string | null; name?: string; steps?: Array<{ conclusion?: string | null; name?: string }> }>;
            };
            const failedJob = jobsData.jobs?.find((job) => job.conclusion === "failure");
            const failedStep = failedJob?.steps?.find((step) => step.conclusion === "failure")?.name || failedJob?.name;
            if (failedStep) failureSteps.set(run.id, failedStep);
          } catch {
            // Run details remain available from the GitHub Actions link.
          }
        }));
        ghRuns = runList.map((r) => ({
          id: r.id,
          status: r.status,
          conclusion: r.conclusion,
          created_at: r.created_at,
          url: r.html_url,
          hasVideo: releaseTagsWithMp4.has(`run-${r.id}`) || artifactRunIds.has(r.id),
          failedStep: failureSteps.get(r.id),
        }));
      }
    } catch {
      // Non-fatal
    }
  }

  const youtube = await getConnectedYouTubeChannel(refreshTokenOverride);

  return {
    mode: localDir ? "local+remote" : "remote",
    youtube,
    killSwitchFlag,
    guardrails,
    quota,
    analytics,
    queue,
    recentAudits,
    ghRuns,
  };
}

export async function triggerGitHubWorkflow(opts: {
  mode: string;
  dryRun: boolean;
  prompt?: string;
  feedback?: string;
  model?: string;
  format?: string;
  voice?: string;
  contentMode?: string;
  niche?: string;
}) {
  const ghToken = process.env.GITHUB_TOKEN;
  const ghRepo = process.env.GITHUB_REPO;
  const workflow = process.env.GITHUB_WORKFLOW || "yt-automation.yml";

  if (!ghToken || !ghRepo) {
    throw new WorkflowConfigurationError();
  }

  const res = await fetch(
    `https://api.github.com/repos/${ghRepo}/actions/workflows/${workflow}/dispatches`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${ghToken}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ref: "main",
        inputs: {
          mode: opts.mode,
          dry_run: String(opts.dryRun),
          prompt: opts.prompt || "",
          feedback: opts.feedback || "",
          model: opts.model || "google/gemini-3.5-flash",
          format: opts.format || "both",
          voice: opts.voice || "en-US-AndrewMultilingualNeural",
          content_mode: opts.contentMode || "research",
          niche: opts.niche || "general",
        },
      }),
    }
  );

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`GitHub dispatch failed (${res.status}): ${text}`);
  }
  return { dispatched: true, ...opts };
}

export function toggleLocalKillSwitch(enable: boolean) {
  const localDir = getLocalDir();
  if (!localDir) {
    throw new Error("Local automation directory not mounted in this serverless environment");
  }
  const flagPath = path.join(localDir, "state/KILL_SWITCH.flag");
  fs.mkdirSync(path.dirname(flagPath), { recursive: true });
  if (enable) {
    fs.writeFileSync(flagPath, `Tripped from Web UI at ${new Date().toISOString()}\n`);
  } else if (fs.existsSync(flagPath)) {
    fs.unlinkSync(flagPath);
  }
  return { killSwitchFlag: enable };
}

export function decideQueueItem(videoId: string, approve: boolean) {
  const localDir = getLocalDir();
  if (!localDir) {
    throw new Error("Local automation directory not mounted");
  }
  const safeId = videoId.replace(/[^a-zA-Z0-9_-]/g, "");
  const qDir = path.join(localDir, "queue", safeId);
  if (!fs.existsSync(qDir)) {
    throw new Error(`Queue item ${safeId} not found`);
  }
  if (approve) {
    fs.writeFileSync(path.join(qDir, "approved.flag"), `Approved via Web UI at ${new Date().toISOString()}\n`);
  } else {
    fs.rmSync(qDir, { recursive: true, force: true });
  }
  return { videoId: safeId, approved: approve };
}
