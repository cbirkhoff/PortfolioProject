# Portfolio

Personal portfolio for Cameron Pota Birkhoff, built with [Astro](https://astro.build) as a static site and deployed to GitHub Pages.

The home page is a parking lot of gray cars. Headlights reveal the greeting, the cars dodge the cursor, and clicking a car turns it a quarter clockwise (its headlights turn with it). Right-click, or press and hold on a phone, to repaint a car from a small set of colours; turns and colours are remembered per visitor, with a Reset lot button once anything has changed. The play button lets you drive freely (arrow keys or WASD, Space for the handbrake, on-screen controls on phones) among the parked cars, which stay put as solid obstacles, while the occasional car crosses along the aisles and stops for you. Pointing at the Maze Game card opens its project details in a dialog.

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
- `src/components/PaintPopover.tsx`: the colour swatches that open on right-click or long press.
- `src/lib/lot.ts`: grid, popup layout, and the geometry of a parked car's footprint and headlight beam.
- `src/lib/custom.ts` and `src/lib/paint.ts`: the car colours, and the turns and colours a visitor has chosen, stored in `localStorage` under `lot:v1`.
- `src/lib/drive.ts`: driving physics (a bicycle model with slip-angle tyres, weight transfer, handbrake and tyre marks) and the crossing traffic (no DOM). `collide.ts` has the car-sized rectangle contacts and `skids.ts` the tyre-mark ring buffer.
- `src/components/MazeDialog.astro` and `Gallery.astro`: the server-rendered project dialog.
- `src/data/site.yaml` and `src/data/projects.yaml`: page title, description and project content. Images live in `src/assets/projects/`.

## AI usage tracking

Claude Code usage for this repository is committed as a ledger (`ai-usage/sessions/<sessionId>.json`) and shown at [`/ai/`](https://cbirkhoff.github.io/PortfolioProject/ai/), which has the chart and full breakdown.

<!-- ai-usage:start -->
| Sessions | Active time | Tokens | Est. cost |
| ---: | ---: | ---: | ---: |
| 2 | 3.9 h | 128.6M | $44.99\* |

\* Excludes requests with no known price (28).
<!-- ai-usage:end -->

- **Captured:** per session, start/end time, wall and active minutes (gaps over five minutes are ignored), prompt and request counts, tokens split into the main session and its subagents (input, output, cache reads, cache writes), tool-call counts by tool name (all MCP connector tools folded into one `MCP` count, so connected services stay private), an estimated cost (see below) and Claude Code's own lines-changed totals.
- **Not captured:** prompt or response text, subagent descriptions, file paths, working directories, model names and credentials.
- **How it works:** `.claude/settings.json` runs `scripts/ai-usage.mjs` on the `SessionEnd` hook, so the ledger changes once per session instead of after every turn. Mid-session, run `npm run ai:usage` before committing to fold in the latest numbers (cloud sessions can end without a chance to commit, so do this before the final push). It reads the session's transcript from `~/.claude/projects` (or `$CLAUDE_CONFIG_DIR`), rewrites that session's file only if it changed, and never fails a session. It then recomputes the totals table above from every committed ledger file, rewriting only the text between the `<!-- ai-usage:start -->` and `<!-- ai-usage:end -->` lines. If two branches conflict on the table, take either side and re-run `npm run ai:usage`. It does not commit; review and commit the ledger changes yourself.
- **Backfill:** `npm run ai:usage` scans every session recorded for this project, worktrees included. Use `--project-dir <path>` to point it at a different checkout.
- **Cost:** estimated per request from its tokens (input, output, cache reads, 5-minute and 1-hour cache writes) at list prices, with the long-prompt tier and the fast-mode multiplier applied where the table says so. Prices are API list prices, so subscription or plan discounts are not reflected. Each entry records `costSource` (`tokens` or `checkpoint`), `pricingAsOf` and `unpricedRequests`; `linesAdded` and `linesRemoved` are always Claude Code's checkpoint values.
- **Price table:** a JSON file kept outside the repository on purpose, so model names never get committed. It is read from `$AI_USAGE_PRICING`, else `<claude config dir>/ai-usage/pricing.json` (`$CLAUDE_CONFIG_DIR` or `~/.claude`). Prices are USD per million tokens:

  ```json
  {
    "asOf": "YYYY-MM-DD",
    "source": "where the prices came from",
    "fastMultiplier": 2,
    "models": {
      "<model-id>": {
        "input": 0, "output": 0, "cacheWrite5m": 0, "cacheWrite1h": 0, "cacheRead": 0,
        "longPrompt": { "above": 200000, "input": 0, "output": 0, "cacheWrite5m": 0, "cacheWrite1h": 0, "cacheRead": 0 }
      }
    }
  }
  ```

  `longPrompt` is optional and applies to a request whose prompt (input plus cache reads and writes) exceeds `above` tokens. Requests whose model is missing from the table, or whose prices are incomplete, are counted in `unpricedRequests` and add nothing to the cost. Without a table, the cost falls back to Claude Code's own checkpoint (which is written rarely and lags), or `null` if there is none.
- **Reuse:** copy `scripts/ai-usage.mjs` and `.claude/settings.json` into another repository. It has no dependencies and needs Node 22 or newer. To show the totals table there, add the two marker lines, each on its own line, to its `README.md`; without them the README is left alone. Resolve conflicts on the table the same way: take either side and re-run the script with `--all`.

## Deployment

Pushing to `master` runs `.github/workflows/deploy.yml`. In the repository settings, set **Pages > Source** to **GitHub Actions**.
