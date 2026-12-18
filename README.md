# Portfolio

Personal portfolio for Cameron Pota Birkhoff, built with [Astro](https://astro.build) as a static site and deployed to GitHub Pages.

The home page is a parking lot of gray cars. Headlights reveal the greeting, the cars dodge the cursor, and the play button fades the other cars away and lets you drive freely (arrow keys or WASD, on-screen controls on phones) while the occasional car crosses the page and steers around you. Pointing at the Maze Game card opens its project details in a dialog.

## Commands

```sh
npm install      # install dependencies
npm run dev      # start the dev server
npm run build    # build to dist/
npm run check    # type-check
npm test         # unit tests (vitest)
npm run ai:usage # rebuild the AI usage ledger from local Claude Code transcripts
```

## Layout

- `src/components/FlatLot.tsx`: the interactive Preact island (cars, popups, driving mode, touch controls).
- `src/lib/lot.ts`: grid and popup layout.
- `src/lib/drive.ts`: driving physics and the crossing cars that avoid the player and each other (no DOM).
- `src/components/MazeDialog.astro` and `Gallery.astro`: the server-rendered project dialog.
- `src/data/site.yaml` and `src/data/projects.yaml`: page title, description and project content. Images live in `src/assets/projects/`.

## AI usage tracking

Claude Code usage for this repository is committed as a ledger (`ai-usage/sessions/<sessionId>.json`) and shown at `/ai/`.

- **Captured:** per session, start/end time, wall and active minutes (gaps over five minutes are ignored), prompt and request counts, tokens split into the main session and its subagents (input, output, cache reads, cache writes), tool-call counts by tool name (all MCP connector tools folded into one `MCP` count, so connected services stay private), and Claude Code's own cost and lines-changed totals.
- **Not captured:** prompt or response text, subagent descriptions, file paths, working directories, model names and credentials.
- **How it works:** `.claude/settings.json` runs `scripts/ai-usage.mjs` on the `Stop` and `SessionEnd` hooks. It reads the session's transcript from `~/.claude/projects` (or `$CLAUDE_CONFIG_DIR`), rewrites that session's file only if it changed, and never fails a session. It does not commit; review and commit the ledger changes yourself.
- **Backfill:** `npm run ai:usage` scans every session recorded for this project, worktrees included. Use `--project-dir <path>` to point it at a different checkout.
- **Reuse:** copy `scripts/ai-usage.mjs` and `.claude/settings.json` into another repository. It has no dependencies and needs Node 22 or newer.

## Deployment

Pushing to `master` runs `.github/workflows/deploy.yml`. In the repository settings, set **Pages > Source** to **GitHub Actions**.
