import { NextRequest, NextResponse } from "next/server";
import {
  decideQueueItem,
  toggleLocalKillSwitch,
  triggerGitHubWorkflow,
  WorkflowConfigurationError,
} from "@/lib/automationClient";
import { hasSameOrigin } from "@/lib/request-security";

const MAX_WORKFLOW_PROMPT_LENGTH = 50_000;

export async function POST(req: NextRequest) {
  try {
    if (!hasSameOrigin(req)) {
      return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
    }
    const payload: unknown = await req.json().catch(() => null);
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return NextResponse.json({ error: "Request body must be a JSON object" }, { status: 400 });
    }
    const body = payload as Record<string, unknown>;
    if (typeof body.action !== "string") {
      return NextResponse.json({ error: "Action is required" }, { status: 400 });
    }

    if (body.action === "trigger_workflow") {
      for (const field of ["mode", "prompt", "feedback", "model", "format", "voice", "contentMode", "niche"]) {
        if (body[field] !== undefined && typeof body[field] !== "string") {
          return NextResponse.json({ error: `${field} must be a string` }, { status: 400 });
        }
      }
      if (typeof body.prompt === "string" && body.prompt.length > MAX_WORKFLOW_PROMPT_LENGTH) {
        return NextResponse.json(
          { error: `Prompt is too long. Keep it under ${MAX_WORKFLOW_PROMPT_LENGTH.toLocaleString()} characters so GitHub Actions can accept it.` },
          { status: 413 }
        );
      }
      const contentMode = body.contentMode;
      const format = body.format;
      const mode = body.mode;
      if (typeof contentMode === "string" && !["research", "script", "story"].includes(contentMode)) {
        return NextResponse.json({ error: "Content type must be research, script, or story" }, { status: 400 });
      }
      if (typeof format === "string" && !["9x16", "16x9", "both"].includes(format)) {
        return NextResponse.json({ error: "Video size must be 9x16, 16x9, or both" }, { status: 400 });
      }
      if (typeof mode === "string" && !["produce", "moderate", "analytics", "full"].includes(mode)) {
        return NextResponse.json({ error: "Workflow mode is not supported" }, { status: 400 });
      }
      if (typeof body.model === "string" && (body.model.length > 128 || /[^\w./:+-]/.test(body.model))) {
        return NextResponse.json({ error: "Model id is not valid" }, { status: 400 });
      }
      const result = await triggerGitHubWorkflow({
        mode: typeof body.mode === "string" ? body.mode : "full",
        dryRun: body.dryRun !== false,
        prompt: typeof body.prompt === "string" ? body.prompt : undefined,
        feedback: typeof body.feedback === "string" ? body.feedback : undefined,
        model: typeof body.model === "string" ? body.model : undefined,
        format: typeof body.format === "string" ? body.format : undefined,
        voice: typeof body.voice === "string" ? body.voice : undefined,
        contentMode: typeof body.contentMode === "string" ? body.contentMode : undefined,
        niche: typeof body.niche === "string" ? body.niche : undefined,
      });
      return NextResponse.json(result);
    }
    if (body.action === "toggle_kill_switch") {
      return NextResponse.json(toggleLocalKillSwitch(Boolean(body.enable)));
    }
    if (body.action === "approve_video" && typeof body.videoId === "string" && body.videoId) {
      return NextResponse.json(decideQueueItem(body.videoId, true));
    }
    if (body.action === "reject_video" && typeof body.videoId === "string" && body.videoId) {
      return NextResponse.json(decideQueueItem(body.videoId, false));
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Action failed" },
      { status: err instanceof WorkflowConfigurationError ? 503 : 500 }
    );
  }
}
