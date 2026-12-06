import { NextRequest, NextResponse } from "next/server";
import {
  decideQueueItem,
  toggleLocalKillSwitch,
  triggerGitHubWorkflow,
  WorkflowConfigurationError,
} from "@/lib/automationClient";
import { hasSameOrigin } from "@/lib/request-security";

export async function POST(req: NextRequest) {
  try {
    if (!hasSameOrigin(req)) {
      return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
    }
    const body = (await req.json()) as {
      action: string;
      mode?: string;
      dryRun?: boolean;
      prompt?: string;
      feedback?: string;
      model?: string;
      format?: string;
      voice?: string;
      contentMode?: string;
      niche?: string;
      enable?: boolean;
      videoId?: string;
    };

    if (body.action === "trigger_workflow") {
      const result = await triggerGitHubWorkflow({
        mode: body.mode || "full",
        dryRun: body.dryRun !== false,
        prompt: body.prompt,
        feedback: body.feedback,
        model: body.model,
        format: body.format,
        voice: body.voice,
        contentMode: body.contentMode,
        niche: body.niche,
      });
      return NextResponse.json(result);
    }
    if (body.action === "toggle_kill_switch") {
      return NextResponse.json(toggleLocalKillSwitch(Boolean(body.enable)));
    }
    if (body.action === "approve_video" && body.videoId) {
      return NextResponse.json(decideQueueItem(body.videoId, true));
    }
    if (body.action === "reject_video" && body.videoId) {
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
