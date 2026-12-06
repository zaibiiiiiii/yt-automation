const FILLER_OPENERS = [/^\s*(in this video|welcome|today we|hey guys|let'?s talk|let'?s dive|have you ever wondered)/i];
const TENSION = /\b(never|nobody|no one|secret|why|how|what happened|the real|before|until|last|only|mistake|lost|vanish\w*|collaps\w*|warn\w*|quietly|hidden|wrong|really)\b/gi;

/**
 * Cheap, deterministic proxy for hook strength (0-10). It rewards the traits retention-focused
 * hooks tend to share (short, specific, tension, no filler). It is NOT a view predictor:
 * real performance data from analytics should replace it over time.
 */
export function scoreHook(text, profile = {}) {
  const hook = String(text || "").trim();
  if (!hook) return 0;
  const words = hook.split(/\s+/).filter(Boolean);
  let score = 5;
  if (words.length >= 6 && words.length <= 14) score += 1.5;
  else if (words.length > 18) score -= 2;
  else if (words.length < 4) score -= 1.5;
  if (/\d/.test(hook)) score += 1;
  const tension = (hook.match(TENSION) || []).length;
  score += Math.min(2, tension);
  if (hook.includes("?")) score += 0.5;
  if (FILLER_OPENERS.some((re) => re.test(hook))) score -= 3;
  for (const phrase of profile.avoid || []) if (hook.toLowerCase().includes(String(phrase).toLowerCase())) score -= 2;
  if ((hook.match(/!/g) || []).length > 1 || (hook.length > 12 && hook === hook.toUpperCase())) score -= 1.5;
  return Math.max(0, Math.min(10, Number(score.toFixed(2))));
}

/** Choose the strongest hook among LLM options and the original; returns ranking for the audit log. */
export function pickBestHook(options, originalHook, profile = {}) {
  const pool = [...new Set([originalHook, ...(Array.isArray(options) ? options : [])].map((h) => String(h || "").trim()).filter(Boolean))];
  const ranked = pool.map((text) => ({ text, score: scoreHook(text, profile) })).sort((a, b) => b.score - a.score);
  return { best: ranked[0]?.text || String(originalHook || ""), ranked };
}
