import { auditLog } from "../core/audit.mjs";

/**
 * Filter claims so every retained factual claim has a valid sourceId in `sources`.
 */
export function enforceClaimSourcing(claims, sources, videoId) {
  const validIds = new Set(sources.map((s) => s.id));
  const kept = [];
  const dropped = [];

  for (const claim of claims) {
    if (claim?.sourceId && validIds.has(claim.sourceId) && String(claim.text || "").trim()) {
      kept.push(claim);
    } else {
      dropped.push(claim);
    }
  }

  if (dropped.length > 0) {
    auditLog(videoId, "script", "dropped_unsourced_claims", {
      droppedCount: dropped.length,
      droppedTexts: dropped.map((d) => d?.text || ""),
    });
  }
  return kept;
}

async function callMultiModelJson({ model, prompt }) {
  if (model.startsWith("gemini") && process.env.GEMINI_API_KEY) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${process.env.GEMINI_API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json" },
        }),
      }
    );
    if (!res.ok) throw new Error(`Gemini ${model} error ${res.status}`);
    const data = await res.json();
    const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    return raw ? JSON.parse(raw) : null;
  }

  if (model.startsWith("gpt") && process.env.OPENAI_API_KEY) {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        response_format: { type: "json_object" },
        messages: [{ role: "user", content: prompt }],
      }),
    });
    if (!res.ok) throw new Error(`OpenAI ${model} error ${res.status}`);
    const data = await res.json();
    const raw = data?.choices?.[0]?.message?.content;
    return raw ? JSON.parse(raw) : null;
  }

  return null;
}

/**
 * Build a sourced documentary script from a scored topic or custom prompt.
 * Supports multiple models: gemini-2.5-flash, gemini-2.5-pro, gpt-4o-mini, gpt-4o, deterministic-offline.
 */
export async function generateSourcedScript(topic, videoId, { model = process.env.LLM_MODEL || "gemini-2.5-flash" } = {}) {
  const sources = (topic.sources || [topic.source || "user_prompt"]).map((src, i) => ({
    id: `SRC-${i + 1}`,
    name: src,
    url: topic.url || "https://example.org/prompt",
    title: topic.title,
  }));

  const primarySrcId = sources[0].id;
  let hook = topic.customPrompt ? topic.customPrompt : `${topic.title}.`;
  let claims = [
    {
      text: topic.customPrompt
        ? topic.customPrompt
        : `Reported across ${sources.length} independent feed${sources.length > 1 ? "s" : ""}: ${topic.title}.`,
      sourceId: primarySrcId,
      numbers: [],
    },
  ];

  if (model !== "deterministic-offline") {
    try {
      const feedback = (process.env.FEEDBACK_NOTES || "").trim();
      const baseTopic = topic.customPrompt || topic.title;
      const prompt = feedback
        ? `Revise the documentary script for: "${baseTopic}". Apply this user feedback: "${feedback}". Return JSON with { "hook": string, "claims": [{"text": string, "sourceId": "${primarySrcId}", "numbers": string[]}] }. Every claim MUST cite "${primarySrcId}".`
        : `Write a high-retention documentary script based on: "${baseTopic}". Return JSON with { "hook": string, "claims": [{"text": string, "sourceId": "${primarySrcId}", "numbers": string[]}] }. Every claim MUST cite "${primarySrcId}".`;
      const parsed = await callMultiModelJson({ model, prompt });
      if (parsed?.hook) hook = parsed.hook;
      if (Array.isArray(parsed?.claims) && parsed.claims.length > 0) claims = parsed.claims;
    } catch (err) {
      auditLog(videoId, "script", "model_fallback", {
        model,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const sourcedClaims = enforceClaimSourcing(claims, sources, videoId);
  if (sourcedClaims.length === 0) {
    throw new Error(`All claims dropped as unsourced for ${videoId}`);
  }

  const fullNarration = topic.customPrompt && model === "deterministic-offline"
    ? topic.customPrompt
    : [hook, ...sourcedClaims.map((c) => c.text)].join(" ");

  const scriptObj = {
    videoId,
    modelUsed: model,
    title: topic.title,
    hook,
    claims: sourcedClaims,
    sources,
    fullNarration,
  };

  auditLog(videoId, "script", "ok", {
    model,
    claimCount: sourcedClaims.length,
    sourceCount: sources.length,
  });

  return scriptObj;
}
