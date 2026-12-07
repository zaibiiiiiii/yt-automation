export type WriterModel = { id: string; name: string };
export type WriterGroup = { label: string; models: WriterModel[] };

const PROVIDER_LABELS: Record<string, string> = {
  google: "Google",
  openai: "OpenAI",
  anthropic: "Anthropic",
  "meta-llama": "Meta",
  deepseek: "DeepSeek",
  qwen: "Qwen",
  mistralai: "Mistral",
  amazon: "Amazon",
  cohere: "Cohere",
  xai: "xAI",
};

export const RECOMMENDED_WRITER_IDS = [
  "google/gemini-3.5-flash",
  "google/gemini-3.5-flash-lite",
  "google/gemini-3.8-flash",
  "openai/gpt-4o-mini",
  "openai/gpt-4o",
  "anthropic/claude-sonnet-4.6",
];

export const FALLBACK_WRITER_MODELS: WriterModel[] = [
  { id: "google/gemini-3.5-flash", name: "Gemini 3.5 Flash" },
  { id: "google/gemini-3.5-flash-lite", name: "Gemini 3.5 Flash Lite" },
  { id: "google/gemini-3.8-flash", name: "Gemini 3.8 Flash" },
  { id: "google/gemini-3.7-flash", name: "Gemini 3.7 Flash" },
  { id: "google/gemini-2.5-flash-lite", name: "Gemini 2.5 Flash Lite" },
  { id: "openai/gpt-4o-mini", name: "GPT-4o Mini" },
  { id: "openai/gpt-4o", name: "GPT-4o" },
  { id: "openai/gpt-4.1-mini", name: "GPT-4.1 Mini" },
  { id: "openai/gpt-4.1", name: "GPT-4.1" },
  { id: "openai/gpt-5", name: "GPT-5" },
  { id: "openai/gpt-5-mini", name: "GPT-5 Mini" },
  { id: "anthropic/claude-sonnet-4.6", name: "Claude Sonnet 4.6" },
  { id: "anthropic/claude-opus-4.6", name: "Claude Opus 4.6" },
  { id: "anthropic/claude-haiku-4.5", name: "Claude Haiku 4.5" },
  { id: "deepseek/deepseek-v4-flash", name: "DeepSeek V4 Flash" },
  { id: "meta-llama/llama-3.3-70b-instruct", name: "Llama 3.3 70B" },
  { id: "qwen/qwen3.8-flash", name: "Qwen 3.8 Flash" },
  { id: "mistralai/mistral-small-2603", name: "Mistral Small" },
  { id: "deterministic-offline", name: "Exact prompt (no rewrite)" },
];

type OpenRouterModel = {
  id?: string;
  name?: string;
  architecture?: { output_modalities?: string[] };
};

function asOpenRouterModel(value: unknown): OpenRouterModel | null {
  if (!value || typeof value !== "object") return null;
  const item = value as OpenRouterModel;
  return typeof item.id === "string" || item.id === undefined ? item : null;
}

export function isWriterModel(model: unknown) {
  const item = asOpenRouterModel(model);
  if (!item) return false;
  const id = String(item.id || "");
  if (!id.includes("/") || id.startsWith("~") || /:(batch|tee)$/.test(id)) return false;
  if (/(^|\/|:).*(image|lyria|audio|whisper|embed|moderation|tts|nano-banana)/i.test(id)) return false;
  const outputs = item.architecture?.output_modalities || [];
  return !outputs.length || outputs.includes("text");
}

export function catalogWriterModels(raw: unknown[]): WriterGroup[] {
  const seen = new Set<string>();
  const models: WriterModel[] = [];
  for (const value of raw) {
    const item = asOpenRouterModel(value);
    if (!item || !isWriterModel(item) || seen.has(item.id || "")) continue;
    seen.add(item.id as string);
    models.push({ id: item.id as string, name: String(item.name || item.id).replace(/^[^:]+:\s*/, "") });
  }
  for (const fallback of FALLBACK_WRITER_MODELS) {
    if (!seen.has(fallback.id)) {
      seen.add(fallback.id);
      models.push(fallback);
    }
  }

  const byId = new Map(models.map((model) => [model.id, model]));
  const recommended = [...RECOMMENDED_WRITER_IDS, "deterministic-offline"]
    .map((id) => byId.get(id) || (id === "deterministic-offline" ? { id, name: "Exact prompt (no rewrite)" } : null))
    .filter(Boolean) as WriterModel[];

  const groups = new Map<string, WriterModel[]>();
  for (const model of models) {
    if (model.id === "deterministic-offline") continue;
    const provider = model.id.split("/")[0];
    const label = PROVIDER_LABELS[provider] || provider;
    const list = groups.get(label) || [];
    list.push(model);
    groups.set(label, list);
  }

  return [
    { label: "OpenRouter · Recommended", models: recommended },
    ...[...groups.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([label, items]) => ({
      label: `OpenRouter · ${label}`,
      models: items.sort((a, b) => a.name.localeCompare(b.name)),
    })),
  ];
}

export function fallbackWriterGroups(): WriterGroup[] {
  return catalogWriterModels(FALLBACK_WRITER_MODELS);
}
