# yt-automation

Scheduled pipeline: scout/choose a topic → script → voice → visuals → Remotion render → QA gates → approval routing → scheduled YouTube upload → analytics feedback.

## Content modes (`CONTENT_MODE`, or the `content_mode` workflow input)

| Mode | Use for | Behaviour |
|---|---|---|
| `research` (default) | Factual videos | Facts must be supported by fetched sources (Wikipedia, Tavily's ranked search results, and URLs supplied in the prompt; Firecrawl extracts supplied pages when `FIRECRAWL_API_KEY` is set). If nothing readable is found it stops and tells you what to change. |
| `script` | Your own finished text | Narrates your text word for word. An LLM (if configured) only adds visual direction. No research, no invented content. |
| `story` | Original fiction | Writes an original story from your brief. No source gate; description is labelled as fiction. |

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
