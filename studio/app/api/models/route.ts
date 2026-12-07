import { NextResponse } from "next/server";
import { catalogWriterModels, fallbackWriterGroups } from "@/lib/writerModels";

let cached: { at: number; groups: ReturnType<typeof catalogWriterModels> } | null = null;
const CACHE_MS = 60 * 60 * 1000;

export async function GET() {
  if (cached && Date.now() - cached.at < CACHE_MS) {
    return NextResponse.json({ groups: cached.groups });
  }
  try {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (process.env.OPENROUTER_API_KEY) headers.Authorization = `Bearer ${process.env.OPENROUTER_API_KEY}`;
    const response = await fetch("https://openrouter.ai/api/v1/models", {
      headers,
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) throw new Error(`OpenRouter models ${response.status}`);
    const payload = (await response.json()) as { data?: unknown[] };
    const groups = catalogWriterModels(Array.isArray(payload.data) ? payload.data : []);
    cached = { at: Date.now(), groups };
    return NextResponse.json({ groups });
  } catch {
    return NextResponse.json({ groups: fallbackWriterGroups(), fallback: true });
  }
}
