"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { fallbackWriterGroups, type WriterGroup } from "@/lib/writerModels";

interface StatusData {
  mode: string;
  youtube?: {
    connected: boolean;
    oauthConfigured: boolean;
    id?: string;
    title?: string;
    customUrl?: string;
    thumbnail?: string;
    subscribers?: string;
    views?: string;
    videos?: string;
  };
  killSwitchFlag: boolean;
  guardrails: {
    strikes: number;
    qaFailStreak: number;
    apiErrorStreak: number;
    lastAvgRetentionPct: number | null;
  };
  quota: {
    date: string;
    uploadsToday: number;
    quotaUsedToday: number;
    repliesToday: number;
  };
  analytics: {
    avgRetentionPct?: number;
    avgViewDurationSec?: number;
    subscribersGained?: number;
    sample?: number;
    bestHoursUtc?: number[];
  } | null;
  queue: Array<{ videoId: string; title: string; matched: string[]; approved: boolean }>;
  ghRuns: Array<{
    id: number;
    status: string;
    conclusion: string | null;
    created_at: string;
    url?: string;
    hasVideo?: boolean;
    failedStep?: string;
  }>;
}

interface ChannelVideo {
  id: string;
  title: string;
  publishedAt: string;
  thumbnail: string;
  privacyStatus: string;
  views: string;
  likes: string;
}

interface UploadResult {
  complete?: boolean;
  error?: string;
  nextOffset?: number;
  url?: string;
}

async function transferInChunks(
  fileSize: number,
  chunkSize: number,
  readChunk: (start: number, endExclusive: number) => Promise<Blob>,
  onProgress: (value: number) => void
): Promise<UploadResult> {
  let offset = 0;
  let chunksSent = 0;

  while (offset < fileSize) {
    if (++chunksSent > Math.ceil(fileSize / (256 * 1024)) + 8) {
      throw new Error("Upload made too many retries. Start it again.");
    }
    const endExclusive = Math.min(offset + chunkSize, fileSize);
    const blob = await readChunk(offset, endExclusive);
    if (blob.size !== endExclusive - offset) throw new Error("Could not read the next video chunk");

    const response = await fetch("/api/youtube/upload-file", {
      method: "PUT",
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Range": `bytes ${offset}-${endExclusive - 1}/${fileSize}`,
      },
      body: blob,
    });
    const result = (await response.json()) as UploadResult;
    if (!response.ok) throw new Error(result.error || "Video upload failed");
    if (result.complete) {
      onProgress(100);
      return result;
    }

    const nextOffset = Number(result.nextOffset);
    if (!Number.isSafeInteger(nextOffset) || nextOffset <= offset || nextOffset > endExclusive) {
      throw new Error("YouTube did not confirm this upload chunk. Start the upload again.");
    }
    offset = nextOffset;
    onProgress(Math.min(99, Math.round((offset / fileSize) * 100)));
  }

  throw new Error("YouTube did not finalize the uploaded video");
}

const STARTER_IDEAS = [
  "Explain how the 1914 European borders triggered World War I in 30 seconds",
  "How one line of forgotten code cost Knight Capital $440 million in 45 minutes",
];

export default function StudioPage() {
  const router = useRouter();
  const [tab, setTab] = useState<"create" | "review" | "upload" | "account">("create");
  const [data, setData] = useState<StatusData | null>(null);
  const [channelVideos, setChannelVideos] = useState<ChannelVideo[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [awaitingWorkflowRun, setAwaitingWorkflowRun] = useState(false);
  const pendingWorkflowRef = useRef<{ startedAt: number; previousRunId: number } | null>(null);

  // Create tab
  const [prompt, setPrompt] = useState("");
  const [feedback, setFeedback] = useState("");
  const [contentMode, setContentMode] = useState("research");
  const [niche, setNiche] = useState("general");
  const [model, setModel] = useState("google/gemini-3.5-flash");
  const [writerGroups, setWriterGroups] = useState<WriterGroup[]>(fallbackWriterGroups());
  const [modelQuery, setModelQuery] = useState("");
  const [modelCatalogNote, setModelCatalogNote] = useState("Built-in OpenRouter list");
  const [format, setFormat] = useState("both");
  const [voice, setVoice] = useState("en-US-AndrewMultilingualNeural");
  const [voicePreviewPlaying, setVoicePreviewPlaying] = useState(false);
  const [voicePreviewStatus, setVoicePreviewStatus] = useState("");
  const [previewOnly, setPreviewOnly] = useState(true);

  // Review tab
  const [activeRunId, setActiveRunId] = useState<number | null>(null);
  const [playerFormat, setPlayerFormat] = useState<"9x16" | "16x9">("9x16");
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [publishTitle, setPublishTitle] = useState("");
  const [publishDescription, setPublishDescription] = useState("");
  const [publishTags, setPublishTags] = useState("");
  const [publishPrivacy, setPublishPrivacy] = useState<"private" | "unlisted" | "public">("private");
  const [publishMadeForKids, setPublishMadeForKids] = useState(false);
  const [publishAt, setPublishAt] = useState("");

  // Upload own video tab
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [upTitle, setUpTitle] = useState("");
  const [upDesc, setUpDesc] = useState("");
  const [upTags, setUpTags] = useState("history, documentary, shorts");
  const [upPrivacy, setUpPrivacy] = useState<"private" | "unlisted" | "public">("private");
  const [upMadeForKids, setUpMadeForKids] = useState(false);
  const [upSchedule, setUpSchedule] = useState("");
  const [upSynthetic, setUpSynthetic] = useState(true);
  const [uploadProgress, setUploadProgress] = useState(0);

  const [busy, setBusy] = useState(false);

  const previewNarrator = () => {
    if (!("speechSynthesis" in window)) {
      setVoicePreviewStatus("Voice preview is not supported in this browser.");
      return;
    }

    const speech = window.speechSynthesis;
    if (speech.speaking || speech.pending) {
      speech.cancel();
      setVoicePreviewPlaying(false);
      setVoicePreviewStatus("Preview stopped.");
      return;
    }

    const utterance = new SpeechSynthesisUtterance(
      "The past is full of stories that changed the world. This is a preview of your selected narrator."
    );
    const locale = voice.split("-").slice(0, 2).join("-");
    const narratorName = voice.split("-").slice(2).join("-").replace(/Neural|Multilingual/gi, "").toLowerCase();
    const browserVoices = speech.getVoices();
    const languageVoices = browserVoices.filter((candidate) =>
      candidate.lang.toLowerCase().startsWith(locale.toLowerCase())
    );
    utterance.lang = locale;
    utterance.rate = 0.94;
    utterance.voice =
      languageVoices.find((candidate) => candidate.name.toLowerCase().includes(narratorName)) ||
      languageVoices[0] ||
      null;
    utterance.onstart = () => {
      setVoicePreviewPlaying(true);
      setVoicePreviewStatus("Playing voice sample.");
    };
    utterance.onend = () => {
      setVoicePreviewPlaying(false);
      setVoicePreviewStatus("Preview finished.");
    };
    utterance.onerror = (event) => {
      setVoicePreviewPlaying(false);
      if (event.error !== "canceled") setVoicePreviewStatus("Could not play the voice sample.");
    };
    speech.speak(utterance);
  };

  useEffect(() => () => window.speechSynthesis?.cancel(), []);

  const load = useCallback(async () => {
    try {
      const [res, vidRes] = await Promise.all([
        fetch("/api/status", { cache: "no-store" }),
        fetch("/api/youtube/videos", { cache: "no-store" }),
      ]);
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (!res.ok) {
        const problem = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(problem?.error || `Could not refresh studio status (${res.status})`);
      }
      const json = (await res.json()) as StatusData;
      if (!Array.isArray(json.ghRuns)) throw new Error("Studio status did not include a valid workflow run list");
      setData(json);
      const pendingWorkflow = pendingWorkflowRef.current;
      const startedRun = pendingWorkflow && json.ghRuns.find((run) =>
        run.id > pendingWorkflow.previousRunId && Date.parse(run.created_at) >= pendingWorkflow.startedAt - 10_000
      );
      if (startedRun) {
        pendingWorkflowRef.current = null;
        setAwaitingWorkflowRun(false);
        setMsg(`Run #${startedRun.id} started. Its status will update here automatically.`);
      }
      if (vidRes.ok) {
        const vjson = (await vidRes.json()) as { videos?: ChannelVideo[] };
        setChannelVideos(vjson.videos || []);
      }
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not refresh studio status");
    }
  }, [router]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    void fetch("/api/models", { cache: "no-store", credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { groups?: WriterGroup[]; fallback?: boolean } | null) => {
        if (Array.isArray(json?.groups) && json.groups.length) {
          setWriterGroups(json.groups);
          const count = json.groups.reduce((sum, group) => sum + group.models.length, 0);
          setModelCatalogNote(json.fallback ? `Built-in OpenRouter list (${count})` : `Live OpenRouter catalog (${count})`);
        }
      })
      .catch(() => {});
  }, []);

  const hasInProgressRuns = Boolean(data?.ghRuns?.some((run) => run.status !== "completed"));

  useEffect(() => {
    if (!hasInProgressRuns && !awaitingWorkflowRun) return;
    const timer = setInterval(() => {
      void load();
    }, awaitingWorkflowRun ? 3000 : 5000);
    return () => clearInterval(timer);
  }, [hasInProgressRuns, awaitingWorkflowRun, load]);

  useEffect(() => {
    if (!awaitingWorkflowRun) return;
    const timer = setTimeout(() => {
      pendingWorkflowRef.current = null;
      setAwaitingWorkflowRun(false);
      setErr("GitHub accepted the request, but its run is not visible yet. Refresh the list or check GitHub Actions for dispatch or permission issues.");
    }, 90_000);
    return () => clearTimeout(timer);
  }, [awaitingWorkflowRun]);

  async function runAction(payload: Record<string, unknown>, successText: string): Promise<boolean> {
    const isWorkflowDispatch = payload.action === "trigger_workflow";
    const dispatchStartedAt = Date.now();
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await fetch("/api/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setErr(json?.error || `The request failed (${res.status}). Please retry or inspect GitHub Actions.`);
        return false;
      } else if (!json) {
        throw new Error("The studio returned an unreadable response. Please retry or inspect GitHub Actions.");
      } else {
        setMsg(successText);
        if (isWorkflowDispatch) {
          pendingWorkflowRef.current = {
            startedAt: dispatchStartedAt,
            previousRunId: data?.ghRuns[0]?.id || 0,
          };
          setAwaitingWorkflowRun(true);
        }
        await load();
        return true;
      }
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Network error — please try again");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleDirectFileUpload(e: FormEvent) {
    e.preventDefault();
    if (!uploadFile) {
      setErr("Please choose an MP4 file first");
      return;
    }
    if ((upPrivacy === "public" || upSchedule) && !window.confirm(
      upSchedule
        ? `Schedule “${upTitle || uploadFile.name}” to become public on YouTube at the selected time?`
        : `Publish “${upTitle || uploadFile.name}” publicly to YouTube now?`
    )) return;

    setBusy(true);
    setMsg(null);
    setErr(null);
    setUploadProgress(0);
    try {
      const initRes = await fetch("/api/youtube/upload-file", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileSize: uploadFile.size,
          title: upTitle || uploadFile.name.replace(/\.[^.]+$/, ""),
          description: upDesc,
          tags: upTags,
          privacyStatus: upPrivacy,
          madeForKids: upMadeForKids,
          publishAt: upSchedule ? new Date(upSchedule).toISOString() : "",
          containsSyntheticMedia: upSynthetic,
        }),
      });
      const init = (await initRes.json()) as { fileSize?: number; chunkSize?: number; error?: string };
      if (!initRes.ok || !init.fileSize || !init.chunkSize) throw new Error(init.error || "Could not start upload");

      const result = await transferInChunks(
        init.fileSize,
        init.chunkSize,
        async (start, endExclusive) => uploadFile.slice(start, endExclusive),
        setUploadProgress
      );
      setMsg(`Uploaded to YouTube! ${result.url || ""}`);
      setUploadFile(null);
      setUpTitle("");
      setUpDesc("");
      setUpSchedule("");
      await load();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  async function handlePublishGeneratedVideo() {
    if (!activeRunId) return;
    if (!publishTitle.trim()) {
      setErr("Add a specific video title before publishing.");
      return;
    }
    if (!window.confirm(
      publishAt
        ? `Schedule “${publishTitle.trim()}” to become public on YouTube at the selected time?`
        : publishPrivacy === "public"
          ? `Publish “${publishTitle.trim()}” publicly to YouTube now?`
          : `Upload “${publishTitle.trim()}” to YouTube as ${publishPrivacy}?`
    )) return;

    setBusy(true);
    setMsg(null);
    setErr(null);
    setUploadProgress(0);
    try {
      const initRes = await fetch("/api/youtube/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          runId: activeRunId,
          format: playerFormat,
          title: publishTitle.trim(),
          description: publishDescription.trim(),
          tags: publishTags,
          privacyStatus: publishPrivacy,
          madeForKids: publishMadeForKids,
          publishAt: publishAt ? new Date(publishAt).toISOString() : "",
        }),
      });
      const init = (await initRes.json()) as { fileSize?: number; chunkSize?: number; error?: string };
      if (!initRes.ok || !init.fileSize || !init.chunkSize) throw new Error(init.error || "Could not start publish");

      const result = await transferInChunks(
        init.fileSize,
        init.chunkSize,
        async (start, endExclusive) => {
          const response = await fetch(`/api/video?runId=${activeRunId}&format=${playerFormat}`, {
            headers: { Range: `bytes=${start}-${endExclusive - 1}` },
            cache: "no-store",
          });
          if (!response.ok || response.status !== 206) {
            throw new Error("Could not read the next video segment from this run");
          }
          return response.blob();
        },
        setUploadProgress
      );
      setMsg(`Published to YouTube! ${result.url || ""}`);
      await load();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Publish failed");
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
  }

  const friendlyRunStatus = (status: string, conclusion: string | null, hasVideo?: boolean) => {
    if (status !== "completed") return { label: "Creating video...", color: "text-amber-300 bg-amber-400/15" };
    if (conclusion === "cancelled") return { label: "Cancelled", color: "text-slate-300 bg-white/10" };
    if (conclusion === "success" && hasVideo) return { label: "Ready to Watch", color: "text-emerald-300 bg-emerald-400/15" };
    if (conclusion === "success") return { label: "Completed (No Video)", color: "text-slate-300 bg-white/10" };
    if (hasVideo) return { label: "Video ready · Run failed", color: "text-amber-200 bg-amber-400/15" };
    return { label: "Failed · No video", color: "text-rose-300 bg-rose-400/15" };
  };
  const activeRunCanPublish = data?.ghRuns.some(
    (run) => run.id === activeRunId && run.status === "completed" && run.conclusion === "success" && run.hasVideo
  ) || false;

  return (
    <main className="min-h-screen bg-[#07090D] text-slate-100 p-5 md:p-10">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-5">
          <div>
            <h1 className="text-2xl font-bold text-white">Video Studio</h1>
            <p className="text-sm text-slate-400">Create, review, upload, and manage your YouTube channel.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {data?.youtube?.connected ? (
              <button
                onClick={() => setTab("account")}
                className="flex items-center gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-left hover:bg-emerald-500/20"
              >
                {data.youtube.thumbnail && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={data.youtube.thumbnail}
                    alt={data.youtube.title || "Channel"}
                    className="h-7 w-7 rounded-full"
                  />
                )}
                <div>
                  <div className="text-xs font-bold text-white leading-tight">{data.youtube.title}</div>
                  <div className="text-[11px] text-emerald-300 leading-tight">
                    {data.youtube.customUrl || data.youtube.id} • {data.youtube.subscribers || "0"} subs
                  </div>
                </div>
              </button>
            ) : (
              <a
                href="/api/youtube/auth"
                className="rounded-lg border border-amber-400/50 bg-amber-400/10 px-3.5 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-400/20"
              >
                Connect YouTube Account
              </a>
            )}
            <button
              onClick={() => void load()}
              className="rounded-lg border border-white/15 px-3.5 py-2 text-xs font-semibold hover:bg-white/10"
            >
              Refresh
            </button>
            <button
              onClick={() => void logout()}
              className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20"
            >
              Sign Out
            </button>
          </div>
        </header>

        {/* 4-Tab Navigation */}
        <nav className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-xl border border-white/10 bg-[#0D1118] p-1.5">
          {[
            { id: "create", label: "1. Create with AI" },
            { id: "review", label: "2. Review & Publish" },
            { id: "upload", label: "3. Upload Own Video" },
            { id: "account", label: "4. Account & Agents" },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as typeof tab)}
              className={`rounded-lg px-3 py-2.5 text-xs sm:text-sm font-semibold transition ${
                tab === t.id ? "bg-amber-400 text-slate-950" : "text-slate-300 hover:bg-white/5"
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>

        {msg && (
          <div role="status" aria-live="polite" className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300">
            {msg}
          </div>
        )}
        {err && (
          <div role="alert" aria-live="assertive" className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
            {err}
          </div>
        )}

        {/* TAB 1: CREATE WITH AI */}
        {tab === "create" && (
          <section className="rounded-2xl border border-white/10 bg-[#0D1118] p-6 space-y-5">
            <div>
              <h2 className="text-lg font-bold text-white">What video do you want to make?</h2>
              <p className="text-xs text-slate-400 mt-1">
                Describe your idea or paste narration. Leave blank to auto-pick a trending topic.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setPrompt(STARTER_IDEAS[0])}
                className="rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs text-slate-300 hover:border-amber-400"
              >
                Idea: 1914 WWI Map
              </button>
              <button
                type="button"
                onClick={() => setPrompt(STARTER_IDEAS[1])}
                className="rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs text-slate-300 hover:border-amber-400"
              >
                Idea: $440M Wall Street Glitch
              </button>
              <button
                type="button"
                onClick={() => setPrompt("")}
                className="rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs text-slate-300 hover:border-amber-400"
              >
                Auto-Pick Trending Topic
              </button>
            </div>

            <label htmlFor="video-prompt" className="block text-xs font-medium text-slate-300 mb-1.5">Video topic or direction <span className="font-normal text-slate-500">(leave blank to research a fresh topic)</span></label>
            <textarea
              id="video-prompt"
              rows={4}
              maxLength={50000}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Example: Make a 30-second suspense video on how one line of code crashed Wall Street..."
              className="w-full rounded-xl border border-white/10 bg-[#07090D] p-4 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
            />
            <p className="-mt-2 text-xs leading-relaxed text-slate-500">Each run researches live sources, writes a scene-by-scene script, and renders timed captions, motion graphics, and sourced visuals. It looks for licensed video clips on Wikimedia Commons and uses web images or original graphics when no suitable clip is available. Prompts can be up to 50,000 characters.</p>

            <div>
              <label htmlFor="ai-writer-search" className="block text-xs font-medium text-slate-300 mb-1.5">OpenRouter model</label>
              <p className="mb-2 font-mono text-[11px] text-amber-300">{model}</p>
              <input
                id="ai-writer-search"
                value={modelQuery}
                onChange={(e) => setModelQuery(e.target.value)}
                placeholder="Search google/gemini, openai/gpt, anthropic/claude…"
                className="mb-2 w-full rounded-lg border border-white/10 bg-[#07090D] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
              />
              <div className="max-h-56 overflow-y-auto rounded-lg border border-white/10 bg-[#07090D]">
                {writerGroups.map((group) => {
                  const q = modelQuery.trim().toLowerCase();
                  const items = group.models.filter((item) => !q || `${item.id} ${item.name} ${group.label}`.toLowerCase().includes(q));
                  if (!items.length) return null;
                  return (
                    <div key={group.label}>
                      <div className="sticky top-0 bg-[#10141c] px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">{group.label}</div>
                      {items.map((item) => (
                        <button
                          key={`${group.label}-${item.id}`}
                          type="button"
                          onClick={() => setModel(item.id)}
                          className={`flex w-full flex-col items-start gap-0.5 border-t border-white/5 px-3 py-2 text-left ${model === item.id ? "bg-amber-400 text-slate-950" : "text-white hover:bg-white/5"}`}
                        >
                          <span className="text-sm font-semibold">{item.name}</span>
                          <span className={`font-mono text-[11px] ${model === item.id ? "text-slate-800" : "text-slate-400"}`}>{item.id}</span>
                        </button>
                      ))}
                    </div>
                  );
                })}
              </div>
              <p className="mt-1 text-[11px] leading-4 text-slate-500">{modelCatalogNote}. OpenRouter tries this id first, then your fallback list if it is busy.</p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="content-mode" className="block text-xs font-medium text-slate-300 mb-1.5">Content type</label>
                <select
                  id="content-mode"
                  value={contentMode}
                  onChange={(e) => setContentMode(e.target.value)}
                  style={{ colorScheme: "dark" }}
                  className="w-full rounded-lg border border-white/10 bg-[#07090D] px-3 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
                >
                  <option value="research">Factual video with cited research</option>
                  <option value="story">Original story (fiction)</option>
                  <option value="script">Narrate my exact script</option>
                </select>
                <p className="mt-1 text-[11px] leading-4 text-slate-500">Choose Story for imaginative videos such as Baby Garden. Research mode only states facts it can source.</p>
              </div>
              <div>
                <label htmlFor="channel-niche" className="block text-xs font-medium text-slate-300 mb-1.5">Channel style</label>
                <select
                  id="channel-niche"
                  value={niche}
                  onChange={(e) => setNiche(e.target.value)}
                  style={{ colorScheme: "dark" }}
                  className="w-full rounded-lg border border-white/10 bg-[#07090D] px-3 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
                >
                  <option value="general">General</option>
                  <option value="baby-garden">Baby Garden</option>
                  <option value="history-documentary">History documentary</option>
                  <option value="tech-ai">Tech &amp; AI</option>
                  <option value="finance-explainer">Finance explainer</option>
                </select>
                <p className="mt-1 text-[11px] leading-4 text-slate-500">The channel style changes narration, pacing, visuals, and child-safety metadata.</p>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Video Size</label>
                <select
                  value={format}
                  onChange={(e) => setFormat(e.target.value)}
                  style={{ colorScheme: "dark" }}
                  className="w-full rounded-lg border border-white/10 bg-[#07090D] px-3 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
                >
                  <option value="both">Shorts + YouTube (Both)</option>
                  <option value="9x16">YouTube Shorts (Vertical)</option>
                  <option value="16x9">YouTube Video (Wide)</option>
                </select>
              </div>
              <div>
                <label htmlFor="narrator-voice" className="block text-xs font-medium text-slate-300 mb-1.5">Voice</label>
                <div className="flex gap-2">
                  <select
                    id="narrator-voice"
                    value={voice}
                    onChange={(e) => {
                      window.speechSynthesis?.cancel();
                      setVoicePreviewPlaying(false);
                      setVoicePreviewStatus("");
                      setVoice(e.target.value);
                    }}
                    style={{ colorScheme: "dark" }}
                    className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#07090D] px-3 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
                  >
                    <option value="en-US-AndrewMultilingualNeural">Deep Narrator (Andrew)</option>
                    <option value="en-US-GuyNeural">Crisp US (Guy)</option>
                    <option value="en-GB-RyanNeural">British (Ryan)</option>
                    <option value="en-US-AvaNeural">Female (Ava)</option>
                  </select>
                  <button
                    type="button"
                    onClick={previewNarrator}
                    aria-label={voicePreviewPlaying ? "Stop narrator voice preview" : "Play narrator voice preview"}
                    aria-pressed={voicePreviewPlaying}
                    className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 text-xs font-semibold text-slate-200 hover:border-amber-400/40 hover:bg-amber-400/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                  >
                    {voicePreviewPlaying ? (
                      <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3.5 w-3.5 fill-current"><rect x="3" y="3" width="10" height="10" rx="1.5" /></svg>
                    ) : (
                      <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3.5 w-3.5 fill-current"><path d="M4 2.9a.7.7 0 0 1 1.05-.6l8.2 4.8a1.05 1.05 0 0 1 0 1.8l-8.2 4.8A.7.7 0 0 1 4 13.1z" /></svg>
                    )}
                    {voicePreviewPlaying ? "Stop" : "Play voice"}
                  </button>
                </div>
                <p className="mt-1.5 text-[11px] leading-4 text-slate-500">
                  Browser preview uses its closest available voice; finished videos use the selected neural narrator.
                </p>
                <p role="status" aria-live="polite" className="mt-1 min-h-4 text-[11px] text-amber-300">
                  {voicePreviewStatus}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
              <label className="flex items-center gap-2.5 text-sm text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={previewOnly}
                  onChange={(e) => setPreviewOnly(e.target.checked)}
                  className="h-4 w-4 accent-amber-400"
                />
                Preview first before publishing to YouTube
              </label>

              <button
                disabled={busy}
                onClick={async () => {
                  if (!previewOnly && !window.confirm(
                    "This run can upload a video to YouTube after it passes automated checks. Continue?"
                  )) return;
                  const started = await runAction(
                    { action: "trigger_workflow", mode: "produce", dryRun: previewOnly, prompt, model, format, voice, contentMode, niche },
                    "Video creation started! Tracking progress in '2. Review & Publish'."
                  );
                  if (started) setTab("review");
                }}
                className={`glare-btn rounded-xl bg-amber-400 px-7 py-3 text-sm font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50 ${busy ? "orbit-busy" : ""}`}
              >
                  {busy ? "Starting..." : previewOnly ? "Create Preview" : "Create & Schedule"}
              </button>
            </div>
          </section>
        )}

        {/* TAB 2: REVIEW & PUBLISH */}
        {tab === "review" && (
          <section className="space-y-5">
            <div className="rounded-2xl border border-white/10 bg-[#0D1118] p-6">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-white">Your Generated Videos</h2>
                <button onClick={() => void load()} className="text-xs text-amber-400 hover:underline">
                  Refresh list
                </button>
              </div>
              <div className="mt-4 space-y-3">
                {data && data.ghRuns.length === 0 && (
                  <p role="status" className="rounded-xl border border-white/10 bg-[#07090D] p-4 text-sm text-slate-400">
                    No workflow runs are available yet. Configure GitHub Actions access, then create a preview to review your first render.
                  </p>
                )}
                {data?.ghRuns.map((r) => {
                  const st = friendlyRunStatus(r.status, r.conclusion, r.hasVideo);
                  return (
                    <div
                      key={r.id}
                      className="tilt-card flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#07090D] p-4"
                    >
                      <div>
                        <div className="text-sm font-semibold text-white">Video Batch #{r.id}</div>
                        <div className="text-xs text-slate-400">{new Date(r.created_at).toLocaleString()}</div>
                        {r.status === "completed" && r.conclusion === "failure" && !r.hasVideo && (
                          <div className="mt-1 text-[11px] text-rose-300">
                            {r.failedStep ? `Failed at: ${r.failedStep}` : "No MP4 was saved. Open Run details to see the failure."}
                          </div>
                        )}
                        {r.status === "completed" && r.conclusion === "success" && !r.hasVideo && (
                          <div className="mt-1 text-[11px] text-slate-400">The workflow finished without an MP4. Open Run details for the output log.</div>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className={`rounded-full px-3 py-1 text-xs font-semibold ${st.color}`}>
                          {st.label}
                        </span>
                        {r.url && (
                          <a href={r.url} target="_blank" rel="noreferrer" className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:border-amber-400/40 hover:text-amber-300">
                            Run details
                          </a>
                        )}
                        {r.status === "completed" && r.hasVideo && (
                          <>
                            <button
                              onClick={() => {
                                setActiveRunId(r.id);
                                setPlaybackError(null);
                                setPlayerFormat("9x16");
                                setPublishTitle("");
                                setPublishDescription("");
                                setPublishTags("");
                                setPublishAt("");
                                setPublishPrivacy("private");
                                setPublishMadeForKids(niche === "baby-garden");
                              }}
                              className="rounded-lg bg-amber-400 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-300"
                            >
                              Watch Video
                            </button>
                            <a
                              href={`/api/video?runId=${r.id}&format=9x16&download=1`}
                              className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20"
                            >
                              9:16 MP4
                            </a>
                            <a
                              href={`/api/video?runId=${r.id}&format=16x9&download=1`}
                              className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20"
                            >
                              16:9 MP4
                            </a>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {activeRunId && (
              <div className="rounded-2xl border border-amber-400/40 bg-[#0D1118] p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-base font-bold text-white">Video Preview — Batch #{activeRunId}</h3>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        setPlaybackError(null);
                        setPlayerFormat("9x16");
                      }}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                        playerFormat === "9x16" ? "bg-amber-400 text-slate-950" : "bg-white/10 text-slate-300"
                      }`}
                    >
                      9:16 Short
                    </button>
                    <button
                      onClick={() => {
                        setPlaybackError(null);
                        setPlayerFormat("16x9");
                      }}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                        playerFormat === "16x9" ? "bg-amber-400 text-slate-950" : "bg-white/10 text-slate-300"
                      }`}
                    >
                      16:9 Wide
                    </button>
                    <button
                      onClick={() => {
                        setPlaybackError(null);
                        setActiveRunId(null);
                      }}
                      className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-slate-300"
                    >
                      Close
                    </button>
                  </div>
                </div>

                <div className="flex justify-center rounded-xl bg-black p-3">
                  <video
                    key={`${activeRunId}-${playerFormat}`}
                    controls
                    playsInline
                    aria-label={`Generated ${playerFormat === "9x16" ? "vertical" : "wide"} video preview`}
                    onError={() => setPlaybackError("This video could not be played. Try downloading the MP4; if it also fails, open Run details to inspect the render or artifact error.")}
                    className={playerFormat === "9x16" ? "max-h-[520px] rounded-lg" : "w-full max-h-[520px] rounded-lg"}
                    src={`/api/video?runId=${activeRunId}&format=${playerFormat}`}
                  />
                </div>
                {playbackError && (
                  <p role="alert" className="text-sm text-rose-300">{playbackError}</p>
                )}

                {activeRunCanPublish ? (
                <div className="rounded-xl border border-white/10 bg-[#07090D] p-4 space-y-3">
                  <div className="text-sm font-bold text-white">
                    Publish Directly to YouTube{" "}
                    {data?.youtube?.connected ? (
                      <span className="text-emerald-400">({data.youtube.title})</span>
                    ) : (
                      <span className="text-amber-400">(Connect YouTube in Tab 4 first)</span>
                    )}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="generated-title" className="mb-1 block text-xs text-slate-400">Title (required)</label>
                      <input
                        id="generated-title"
                        type="text"
                        maxLength={100}
                        value={publishTitle}
                        onChange={(e) => setPublishTitle(e.target.value)}
                        placeholder="Write an accurate, specific title"
                        className="w-full rounded-lg border border-white/10 bg-[#0D1118] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="generated-privacy" className="mb-1 block text-xs text-slate-400">Visibility</label>
                      <select
                        id="generated-privacy"
                        value={publishPrivacy}
                        onChange={(e) => setPublishPrivacy(e.target.value as typeof publishPrivacy)}
                        className="w-full rounded-lg border border-white/10 bg-[#0D1118] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                      >
                        <option value="private">Private</option>
                        <option value="unlisted">Unlisted</option>
                        <option value="public">Public</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor="generated-description" className="mb-1 block text-xs text-slate-400">Description, sources, and disclosure</label>
                      <textarea
                        id="generated-description"
                        rows={3}
                        maxLength={5000}
                        value={publishDescription}
                        onChange={(e) => setPublishDescription(e.target.value)}
                        placeholder="Add a useful summary and source links. The AI/synthetic media disclosure is added automatically."
                        className="w-full rounded-lg border border-white/10 bg-[#0D1118] p-3 text-xs text-white focus:border-amber-400 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="generated-tags" className="mb-1 block text-xs text-slate-400">Tags (comma separated, optional)</label>
                      <input
                        id="generated-tags"
                        type="text"
                        value={publishTags}
                        onChange={(e) => setPublishTags(e.target.value)}
                        placeholder="history, documentary"
                        className="w-full rounded-lg border border-white/10 bg-[#0D1118] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="generated-schedule" className="mb-1 block text-xs text-slate-400">Schedule (optional)</label>
                      <input
                        id="generated-schedule"
                        type="datetime-local"
                        value={publishAt}
                        onChange={(e) => setPublishAt(e.target.value)}
                        className="w-full rounded-lg border border-white/10 bg-[#0D1118] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                      />
                    </div>
                    <label className="sm:col-span-2 flex items-start gap-2 text-xs text-slate-300">
                      <input
                        type="checkbox"
                        checked={publishMadeForKids}
                        onChange={(e) => setPublishMadeForKids(e.target.checked)}
                        className="mt-0.5 accent-amber-400"
                      />
                      <span>
                        Made for kids (select for child-directed videos; this affects YouTube features and ads).
                      </span>
                    </label>
                  </div>
                  <button
                    disabled={busy || !data?.youtube?.connected || !publishTitle.trim()}
                    onClick={() => void handlePublishGeneratedVideo()}
                    className="rounded-lg bg-emerald-400 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-300 disabled:opacity-40"
                  >
                    {busy ? `Uploading ${uploadProgress}%...` : publishAt ? `Schedule ${playerFormat} on YouTube` : `Upload ${playerFormat} to YouTube`}
                  </button>
                  {busy && <progress aria-label="YouTube upload progress" max={100} value={uploadProgress} className="h-2 w-full accent-emerald-400" />}
                </div>
                ) : (
                  <p role="status" className="rounded-xl border border-amber-400/20 bg-amber-400/5 p-4 text-sm text-amber-200">
                    This render did not complete successfully, so publishing is disabled. You can still preview or download it for troubleshooting.
                  </p>
                )}
              </div>
            )}

            <div className="rounded-2xl border border-white/10 bg-[#0D1118] p-6 space-y-4">
              <h2 className="text-lg font-bold text-white">Revise with feedback</h2>
              <p className="text-xs leading-relaxed text-slate-400">
                Feedback creates a new render; it does not change an existing MP4. Keep the original topic prompt and describe the changes you want, then compare the new run above.
              </p>
              <textarea
                rows={3}
                value={feedback}
                onChange={(e) => setFeedback(e.target.value)}
                placeholder="Tell us what to change (pacing, hook, facts, tone) and click below..."
                className="w-full rounded-xl border border-white/10 bg-[#07090D] p-3.5 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
              />
              <button
                disabled={busy || !feedback.trim()}
                onClick={() =>
                  void runAction(
                    { action: "trigger_workflow", mode: "produce", dryRun: previewOnly, prompt, feedback, model, format, voice, contentMode, niche },
                    "Improved version started! Check 'Your Generated Videos' above in ~2 minutes."
                  )
                }
                className="rounded-xl bg-amber-400 px-6 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-40"
              >
                Apply Feedback &amp; Re-Create
              </button>
            </div>
          </section>
        )}

        {/* TAB 3: UPLOAD OWN VIDEO */}
        {tab === "upload" && (
          <section className="rounded-2xl border border-white/10 bg-[#0D1118] p-6 space-y-5">
            <div>
              <h2 className="text-lg font-bold text-white">Upload Your Own Video to YouTube</h2>
              <p className="text-xs text-slate-400 mt-1">
                Pick any MP4 from your computer, set title, description, tags, and publish or schedule directly.
              </p>
            </div>

            {!data?.youtube?.connected && (
              <div className="rounded-xl border border-amber-400/40 bg-amber-400/10 p-4 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-3">
                <span>Connect your YouTube account first so we know which channel to upload to.</span>
                <a
                  href="/api/youtube/auth"
                  className="rounded-lg bg-amber-400 px-3.5 py-1.5 font-bold text-slate-950"
                >
                  Connect YouTube
                </a>
              </div>
            )}

            <form onSubmit={handleDirectFileUpload} className="space-y-4">
              <div className="rounded-xl border-2 border-dashed border-white/15 bg-[#07090D] p-6 text-center">
                <label htmlFor="video-file" className="mb-3 block text-sm font-semibold text-white">Choose an MP4 video</label>
                <input
                  id="video-file"
                  type="file"
                  accept="video/mp4,.mp4"
                  onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                  className="text-xs text-slate-300"
                />
                {uploadFile && (
                  <p className="mt-2 text-xs text-emerald-400 font-mono">
                    Selected: {uploadFile.name} ({(uploadFile.size / (1024 * 1024)).toFixed(1)} MB)
                  </p>
                )}
              </div>

              <label htmlFor="upload-title" className="block text-xs text-slate-400">Video title</label>
              <input
                id="upload-title"
                type="text"
                required
                maxLength={100}
                value={upTitle}
                onChange={(e) => setUpTitle(e.target.value)}
                placeholder="Video Title (e.g. How 1914 Borders Triggered WWI)"
                className="w-full rounded-xl border border-white/10 bg-[#07090D] px-4 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
              />

              <label htmlFor="upload-description" className="block text-xs text-slate-400">Description</label>
              <textarea
                id="upload-description"
                rows={3}
                maxLength={5000}
                value={upDesc}
                onChange={(e) => setUpDesc(e.target.value)}
                placeholder="Video description, sources, and links..."
                className="w-full rounded-xl border border-white/10 bg-[#07090D] p-3.5 text-sm text-white focus:border-amber-400 focus:outline-none"
              />

              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Tags (comma separated)</label>
                  <input
                    id="upload-tags"
                    type="text"
                    value={upTags}
                    onChange={(e) => setUpTags(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-[#07090D] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Visibility</label>
                  <select
                    value={upPrivacy}
                    onChange={(e) => setUpPrivacy(e.target.value as typeof upPrivacy)}
                    className="w-full rounded-lg border border-white/10 bg-[#07090D] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                  >
                    <option value="private">Private</option>
                    <option value="unlisted">Unlisted</option>
                    <option value="public">Public</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Schedule (Optional)</label>
                  <input
                    type="datetime-local"
                    value={upSchedule}
                    onChange={(e) => setUpSchedule(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-[#07090D] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                  />
                </div>
              </div>

              <label className="flex items-start gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={upMadeForKids}
                  onChange={(e) => setUpMadeForKids(e.target.checked)}
                  className="mt-0.5 accent-amber-400"
                />
                <span>Made for kids (select for child-directed videos; this affects YouTube features and ads).</span>
              </label>

              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={upSynthetic}
                  onChange={(e) => setUpSynthetic(e.target.checked)}
                  className="accent-amber-400"
                />
                Include YouTube AI/synthetic media disclosure
              </label>

              {busy && (
                <div className="space-y-1.5" aria-live="polite">
                  <div className="flex justify-between text-xs text-slate-400">
                    <span>Uploading video to YouTube</span><span>{uploadProgress}%</span>
                  </div>
                  <progress aria-label="YouTube upload progress" max={100} value={uploadProgress} className="h-2 w-full accent-emerald-400" />
                </div>
              )}

              <button
                type="submit"
                disabled={busy || !data?.youtube?.connected || !uploadFile}
                className="rounded-xl bg-emerald-400 px-6 py-3 text-sm font-bold text-slate-950 hover:bg-emerald-300 disabled:opacity-40"
              >
                {busy ? `Uploading to YouTube (${uploadProgress}%)...` : "Upload to YouTube"}
              </button>
            </form>
          </section>
        )}

        {/* TAB 4: ACCOUNT & AGENTS */}
        {tab === "account" && (
          <section className="space-y-5">
            {/* Connected Account Card */}
            <div className="rounded-2xl border border-white/10 bg-[#0D1118] p-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg font-bold text-white">YouTube Channel Account</h2>
                  <p className="text-xs text-slate-400">
                    {data?.youtube?.connected
                      ? `Posting as ${data.youtube.title} (${data.youtube.customUrl || data.youtube.id})`
                      : "No YouTube channel connected yet."}
                  </p>
                </div>
                <a
                  href="/api/youtube/auth"
                  className="rounded-lg bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300"
                >
                  {data?.youtube?.connected ? "Switch / Reconnect Channel" : "Connect YouTube Account"}
                </a>
              </div>

              <div className="mt-5 grid gap-4 sm:grid-cols-4">
                <div className="rounded-xl border border-white/10 bg-[#07090D] p-4">
                  <div className="text-xs text-slate-400">Subscribers</div>
                  <div className="mt-1 text-lg font-bold text-white">{data?.youtube?.subscribers ?? "—"}</div>
                </div>
                <div className="rounded-xl border border-white/10 bg-[#07090D] p-4">
                  <div className="text-xs text-slate-400">Total Views</div>
                  <div className="mt-1 text-lg font-bold text-white">{data?.youtube?.views ?? "—"}</div>
                </div>
                <div className="rounded-xl border border-white/10 bg-[#07090D] p-4">
                  <div className="text-xs text-slate-400">Published Videos</div>
                  <div className="mt-1 text-lg font-bold text-white">{data?.youtube?.videos ?? "—"}</div>
                </div>
                <div className="rounded-xl border border-white/10 bg-[#07090D] p-4">
                  <div className="text-xs text-slate-400">Safety Status</div>
                  <div
                    className={`mt-1 text-lg font-bold ${
                      data?.killSwitchFlag || (data?.guardrails.strikes ?? 0) > 0 || (data?.guardrails.qaFailStreak ?? 0) >= 3 || (data?.guardrails.apiErrorStreak ?? 0) >= 5 || (data?.guardrails.lastAvgRetentionPct !== null && (data?.guardrails.lastAvgRetentionPct ?? 100) < 25)
                        ? "text-rose-400"
                        : "text-emerald-400"
                    }`}
                  >
                    {data?.killSwitchFlag || (data?.guardrails.strikes ?? 0) > 0 || (data?.guardrails.qaFailStreak ?? 0) >= 3 || (data?.guardrails.apiErrorStreak ?? 0) >= 5 || (data?.guardrails.lastAvgRetentionPct !== null && (data?.guardrails.lastAvgRetentionPct ?? 100) < 25)
                      ? "Paused"
                      : "Healthy"}
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#0D1118] p-6">
              <h2 className="text-lg font-bold text-white">Recent viewer performance</h2>
              {data?.analytics?.sample ? (
                <>
                  <div className="mt-4 grid gap-3 sm:grid-cols-3">
                    <div className="rounded-xl border border-white/10 bg-[#07090D] p-4">
                      <div className="text-xs text-slate-400">Average retention</div>
                      <div className="mt-1 text-lg font-bold text-white">{data.analytics.avgRetentionPct?.toFixed(1) ?? "—"}%</div>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-[#07090D] p-4">
                      <div className="text-xs text-slate-400">Average view duration</div>
                      <div className="mt-1 text-lg font-bold text-white">{data.analytics.avgViewDurationSec?.toFixed(1) ?? "—"} sec</div>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-[#07090D] p-4">
                      <div className="text-xs text-slate-400">Subscribers gained</div>
                      <div className="mt-1 text-lg font-bold text-white">{data.analytics.subscribersGained ?? "—"}</div>
                    </div>
                  </div>
                  <p className="mt-3 text-xs text-slate-500">
                    Based on {data.analytics.sample} videos with analytics data. Check YouTube Studio for impressions CTR and Shorts viewed-vs-swiped; this API workflow does not collect those metrics.
                  </p>
                </>
              ) : (
                <p className="mt-2 text-xs text-slate-400">Performance feedback appears after enough videos have analytics data.</p>
              )}
            </div>

            {/* Channel Videos */}
            <div className="rounded-2xl border border-white/10 bg-[#0D1118] p-6">
              <h2 className="text-lg font-bold text-white">Recent Channel Videos</h2>
              {channelVideos.length === 0 ? (
                <p className="mt-2 text-xs text-slate-400">
                  {data?.youtube?.connected
                    ? "No videos found on this channel yet."
                    : "Connect your YouTube account above to manage your channel videos."}
                </p>
              ) : (
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {channelVideos.map((v) => (
                    <a
                      key={v.id}
                      href={`https://www.youtube.com/watch?v=${v.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="flex gap-3 rounded-xl border border-white/10 bg-[#07090D] p-3 hover:border-amber-400/50"
                    >
                      {v.thumbnail && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={v.thumbnail} alt={v.title} className="h-16 w-28 rounded-lg object-cover" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-white">{v.title}</div>
                        <div className="mt-1 text-xs text-slate-400">
                          {v.views} views • {v.likes} likes • {v.privacyStatus}
                        </div>
                      </div>
                    </a>
                  ))}
                </div>
              )}
            </div>

            {/* Autonomous Channel Agents */}
            <div className="rounded-2xl border border-white/10 bg-[#0D1118] p-6 space-y-4">
              <div>
                <h2 className="text-lg font-bold text-white">Automation Workflows</h2>
                <p className="text-xs text-slate-400">
                  Run a workflow on demand or let the GitHub schedule start it automatically.
                </p>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                {[
                  {
                    name: "1. Scout & Trend Agent",
                    schedule: "Daily 11:00 UTC",
                    role: "Scans HN, Reddit, RSS, GitHub, Google Trends & YouTube Most Popular; enforces 14-day deduplication.",
                    mode: "produce",
                  },
                  {
                    name: "2. Script & Source References",
                    schedule: "On every video",
                    role: "Creates a narration draft and attaches source IDs. Source IDs are references; claims still need editorial fact-checking.",
                    mode: "produce",
                  },
                  {
                    name: "3. Director & QA Agent",
                    schedule: "On every video",
                    role: "Builds a scene-based Remotion video with sourced Commons footage where available, open-licensed images, motion graphics, timed captions, and QA checks.",
                    mode: "produce",
                  },
                  {
                    name: "4. Community & Moderation Agent",
                    schedule: "Every hour (:15)",
                    role: "Holds spam/links/slurs for review, skips hostile/political threads, and auto-replies to low-risk comments.",
                    mode: "moderate",
                  },
                  {
                    name: "5. Retention Analytics",
                    schedule: "Daily 11:00 UTC",
                    role: "Reads average viewer retention when YouTube Analytics returns data. CTR, swipe-away, hook rankings, and best posting hours are not currently measured.",
                    mode: "analytics",
                  },
                  {
                    name: "6. Full Autopilot (All Agents)",
                    schedule: "Daily 11:00 UTC",
                    role: "Runs Analytics → Scout → Script → Render → QA as a preview. Review the saved video, then publish it from the Review tab.",
                    mode: "full",
                  },
                ].map((ag) => (
                  <div
                    key={ag.name}
                    className="rounded-xl border border-white/10 bg-[#07090D] p-4 flex flex-col justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-white">{ag.name}</span>
                        <span className="text-[11px] font-mono text-amber-400">{ag.schedule}</span>
                      </div>
                      <p className="mt-1.5 text-xs text-slate-400">{ag.role}</p>
                    </div>
                    <button
                      disabled={busy}
                      onClick={() => {
                        if (ag.mode === "full" && !previewOnly && !window.confirm(
                          "Run the full workflow? It may upload and schedule a video on YouTube after automated checks."
                        )) return;
                        void runAction(
                          { action: "trigger_workflow", mode: ag.mode, dryRun: previewOnly },
                          `${ag.name} started`
                        );
                      }}
                      className="self-start rounded-lg border border-white/15 px-3 py-1.5 text-xs font-semibold hover:bg-white/10 disabled:opacity-40"
                    >
                      Run Workflow
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
