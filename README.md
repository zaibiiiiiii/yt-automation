# YouTube Video Studio

One repository for the video production pipeline and its web control panel.

```text
src/                 Research, scripts, TTS, render, QA, upload and analytics
video-project/       Remotion compositions
studio/              Next.js dashboard for preview, review and publishing
```

Pipeline: scout/choose a topic → script → voice → visuals → Remotion render → QA gates → preview artifact → human review/publish → analytics feedback.

## Run locally

- `npm test` — pipeline unit tests
- `npm run dry-run` — run the pipeline without YouTube mutations
- `npm ci --prefix video-project` — install the renderer
- `npm run studio:dev` — start the dashboard at `http://localhost:3000`
- `npm run studio:test` / `npm run studio:lint` / `npm run studio:build` — validate the dashboard

The daily scheduled run creates a preview and does not publish to YouTube. Review it in the dashboard and publish/schedule it there. Explicitly choosing “Create & Schedule” or dispatching a non-dry-run workflow still enables automatic scheduling after QA.

For local dashboard-to-pipeline access, the dashboard defaults `AUTOMATION_DIR` to `..` (the repository root). Copy `studio/.env.example` to `studio/.env.local` and configure the required values; never commit `.env.local`.

When deploying the dashboard on Vercel, set the project root to `studio`. Its GitHub Actions, OAuth, and YouTube credentials must be configured as server-side environment variables.

## Content modes (`CONTENT_MODE`, or the `content_mode` workflow input)

| Mode | Use for | Behaviour |
|---|---|---|
| `research` (default) | Factual videos | Facts must be supported by fetched sources (Wikipedia, Tavily's ranked search results, and URLs supplied in the prompt; Firecrawl extracts supplied pages when `FIRECRAWL_API_KEY` is set). If nothing readable is found it stops and tells you what to change. |
| `script` | Your own finished text | Narrates your text word for word. An LLM (if configured) only adds visual direction. No research, no invented content. |
| `story` | Original fiction | Writes an original story from your brief. No source gate; description is labelled as fiction. |

For research prompts, long natural-language briefs can start with a visual direction; the pipeline extracts a short subject instead of requiring a `Topic:` heading. Visual sourcing tries configured Pexels footage, openly licensed Wikimedia Commons video and images, then Openverse. Assets are credited in the description; if no suitable asset is found, the renderer uses original motion graphics.

Studio prompts are limited to 50,000 characters. Successful renders are normalized to browser-compatible H.264/yuv420p video with AAC audio in an MP4 container; QA blocks outputs that do not meet that playback profile.

## Niche profiles
`NICHE=<id>` selects `config/niches/<id>.json` (tone, pacing, hook styles, phrases to avoid, music mood). Add a niche by adding a JSON file.

## Voice
`TTS_PROVIDER=edge|elevenlabs|openai`. `edge` is unofficial and not licensed for commercial use; set `COMMERCIAL_MODE=true` to refuse it.

## Music
Add licensed tracks to `music/` and list them in `music/library.json` (see `music/README.md`). Music ducks under narration.

## Learning loop
Each upload records its hook/title/publish time in `state/published_meta.json`. Daily analytics joins that with YouTube per-video retention and, after 5+ videos with views, learns keyword boosts, hook-feature bonuses and best publish hours. Until then defaults are used.

## Operations
- `npm test`: unit tests (isolated; never touch real state)
- `npm run dry-run`: full pipeline without uploads
- `npm run reset-guardrails`: clear QA/API failure streaks after fixing the cause (`-- --clear-strikes` to also clear strikes)
- Kill switch: `KILL_SWITCH=true` or `state/KILL_SWITCH.flag`

## Known limitations
- Held-for-approval videos are not persisted between GitHub Actions runs (the `queue/` folder is ephemeral), so the approval flow only works when run on a machine with a persistent disk.
- Thumbnails are a frame grab; YouTube Shorts do not use custom thumbnails reliably.
- Sound effects are three built-in sounds.
- GitHub Actions render artifacts are stored in the public automation repository; do not put confidential material there. Older GitHub releases may also contain video assets.
- YouTube's Analytics API data collected here does not include thumbnail impression CTR or Shorts viewed-vs-swiped; check those in YouTube Studio.
