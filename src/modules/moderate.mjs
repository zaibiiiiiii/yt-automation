import { auditLog } from "../core/audit.mjs";
import { canReplyToday, checkKillSwitch, recordReplyQuota } from "../core/guardrails.mjs";
import { ytFetch } from "../core/youtubeAuth.mjs";

const SPAM_OR_LINK_RE = /(https?:\/\/|www\.|bit\.ly|t\.me|whatsapp|telegram|crypto\s*signal|free\s*money)/i;
const SLUR_RE = /\b(kys|retard|faggot|nigger|tranny|kill\s*yourself)\b/i;
const HOSTILE_OR_POLITICAL_RE =
  /\b(idiot|stupid|propaganda|fake\s*news|fascist|communist|genocide|trump|biden|election|israel|palestine|russia|ukraine|nazi)\b/i;

export function classifyComment(text) {
  const s = String(text || "");
  if (SPAM_OR_LINK_RE.test(s) || SLUR_RE.test(s)) {
    return { action: "hold", reason: "spam_link_or_slur" };
  }
  if (HOSTILE_OR_POLITICAL_RE.test(s)) {
    return { action: "skip", reason: "hostile_or_political" };
  }
  if (s.trim().length < 4) {
    return { action: "skip", reason: "too_short" };
  }
  return { action: "reply", reason: "low_risk" };
}

async function draftLowRiskReply(commentText) {
  if (process.env.GEMINI_API_KEY) {
    try {
      const prompt = `Write a friendly, neutral 1-sentence reply (max 20 words, no links, no politics) thanking a YouTube viewer for this comment: "${commentText}"`;
      const res = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
        }
      );
      if (res.ok) {
        const json = await res.json();
        const text = json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (text && !HOSTILE_OR_POLITICAL_RE.test(text) && !SPAM_OR_LINK_RE.test(text)) {
          return text;
        }
      }
    } catch {
      // Fallback below
    }
  }
  return "Thanks for watching and sharing your thoughts!";
}

/**
 * Moderate recent channel comments: hold spam/links/slurs; auto-reply only if low-risk & under daily cap.
 */
export async function moderateComments({ dryRun = false } = {}) {
  const ks = checkKillSwitch();
  if (ks.tripped) {
    auditLog("moderation", "moderate", "blocked_by_kill_switch", { reason: ks.reason });
    return { held: 0, replied: 0, skipped: 0, blocked: true };
  }

  const channelId = process.env.YT_CHANNEL_ID;
  if (dryRun || !channelId || !process.env.YT_REFRESH_TOKEN) {
    const sample = [
      { id: "c1", text: "Great breakdown of the timeline!" },
      { id: "c2", text: "Check out free crypto at https://bit.ly/spam" },
      { id: "c3", text: "This is political propaganda!" },
    ];
    const results = sample.map((c) => ({ ...c, ...classifyComment(c.text) }));
    auditLog("moderation", "moderate", "dry_run_ok", { results });
    return {
      held: results.filter((r) => r.action === "hold").length,
      replied: results.filter((r) => r.action === "reply").length,
      skipped: results.filter((r) => r.action === "skip").length,
      dryRun: true,
    };
  }

  const res = await ytFetch(
    `https://www.googleapis.com/youtube/v3/commentThreads?part=snippet&allThreadsRelatedToChannelId=${encodeURIComponent(
      channelId
    )}&maxResults=25`
  );
  const data = await res.json();

  let held = 0;
  let replied = 0;
  let skipped = 0;

  for (const thread of data.items || []) {
    const top = thread.snippet?.topLevelComment;
    if (!top) continue;
    if ((thread.snippet?.totalReplyCount || 0) > 0) continue;

    const decision = classifyComment(top.snippet?.textDisplay || "");
    if (decision.action === "hold") {
      await ytFetch(
        `https://www.googleapis.com/youtube/v3/comments/setModerationStatus?id=${encodeURIComponent(
          top.id
        )}&moderationStatus=heldForReview`,
        { method: "POST" }
      );
      held++;
    } else if (decision.action === "reply" && canReplyToday()) {
      const replyText = await draftLowRiskReply(top.snippet?.textOriginal || "");
      await ytFetch("https://www.googleapis.com/youtube/v3/comments?part=snippet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          snippet: { parentId: top.id, textOriginal: replyText },
        }),
      });
      recordReplyQuota(50);
      replied++;
    } else {
      skipped++;
    }
  }

  auditLog("moderation", "moderate", "ok", { held, replied, skipped });
  return { held, replied, skipped };
}
