import { auditLog } from "../core/audit.mjs";

/**
 * Filter claims so every retained factual claim has a valid sourceId in `sources`.
 * Unsourced claims are dropped and logged.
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

/**
 * Build a sourced documentary script from a scored topic.
 * Uses GEMINI_API_KEY if set, otherwise builds a deterministic sourced script.
 */
export async function generateSourcedScript(topic, videoId) {
  const sources = (topic.sources || [topic.source]).map((src, i) => ({
    id: `SRC-${i + 1}`,
    name: src,
    url: topic.url,
    title: topic.title,
  }));

  const primarySrcId = sources[0].id;
  let hook = `${topic.title}.`;
  let claims = [
    {
      text: `Reported across ${sources.length} independent feed${sources.length > 1 ? "s" : ""}: ${topic.title}.`,
      sourceId: primarySrcId,
      numbers: [],
    },
    {
      text: `Initial reporting surfaced on ${sources[0].name} with rapid engagement.`,
      sourceId: primarySrcId,
      numbers: [],
    },
  ];

  if (process.env.GEMINI_API_KEY) {
    try {
      const prompt = `Write a concise 25-second documentary script about: "${topic.title}". Return JSON with { "hook": string, "claims": [{"text": string, "sourceId": "${primarySrcId}", "numbers": string[]}] }. Every claim MUST cite "${primarySrcId}".`;
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${process.env.GEMINI_API_KEY}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: "application/json" },
          }),
        }
      );
      if (res.ok) {
        const data = await res.json();
        const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed.hook) hook = parsed.hook;
          if (Array.isArray(parsed.claims)) claims = parsed.claims;
        }
      }
    } catch {
      // Fallback to deterministic sourced claims
    }
  }

  const sourcedClaims = enforceClaimSourcing(claims, sources, videoId);
  if (sourcedClaims.length === 0) {
    throw new Error(`All claims dropped as unsourced for ${videoId}`);
  }

  const fullNarration = [hook, ...sourcedClaims.map((c) => c.text)].join(" ");
  const scriptObj = {
    videoId,
    title: topic.title,
    hook,
    claims: sourcedClaims,
    sources,
    fullNarration,
  };

  auditLog(videoId, "script", "ok", {
    claimCount: sourcedClaims.length,
    sourceCount: sources.length,
  });

  return scriptObj;
}
