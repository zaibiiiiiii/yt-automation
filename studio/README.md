# Video Studio Dashboard

Dashboard for the pipeline in the parent repository: trigger runs, preview renders, review status, and publish to YouTube.

## Setup

```bash
npm ci --prefix studio
Copy-Item studio/.env.example studio/.env.local
npm run studio:dev
```

## Environment

| Variable | Purpose |
|---|---|
| `AUTH_SECRET` | ≥16 chars; signs sessions and encrypts the YouTube token cookie |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | Single admin login (replace with real user accounts before multi-client use) |
| `GITHUB_TOKEN` / `GITHUB_REPO` | Fine-grained token (Actions: read/write, Contents: read) and `owner/yt-automation` |
| `AUTOMATION_DIR` | Optional local path to the pipeline repo (defaults to `..`; do not set on Vercel) |
| `YT_CLIENT_ID` / `YT_CLIENT_SECRET` | Google OAuth client for the YouTube connect flow |

## Deploy notes

- Vercel's filesystem is read-only: queue approvals and the kill switch must go through the GitHub API (or a database) in production, not local files.
- Login attempts are rate-limited in memory per instance. Use a shared store before running this for clients.
- For Vercel, configure this directory (`studio`) as the project root.

## Scripts

`npm run dev` · `npm run test` · `npm run build` · `npm run lint`
