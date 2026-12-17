# Portfolio

Personal portfolio for Cameron Pota Birkhoff, built with [Astro](https://astro.build) as a static site and deployed to GitHub Pages.

The home page is a parking lot of gray cars. Headlights reveal the greeting, the cars dodge the cursor, and the play button turns the page into a small drift-racing loop (touch controls on phones). Pointing at the Maze Game card opens its project details in a dialog.

## Commands

```sh
npm install      # install dependencies
npm run dev      # start the dev server
npm run build    # build to dist/
npm run check    # type-check
```

## Layout

- `src/components/FlatLot.tsx`: the interactive Preact island (cars, popups, HUD, touch controls).
- `src/lib/lot.ts`: grid and popup layout.
- `src/lib/race.ts`: track, driving physics, collisions and laps (no DOM).
- `src/components/MazeDialog.astro` and `Gallery.astro`: the server-rendered project dialog.
- `src/data/site.yaml` and `src/data/projects.yaml`: page title, description and project content. Images live in `src/assets/projects/`.

## Deployment

Pushing to `master` runs `.github/workflows/deploy.yml`. In the repository settings, set **Pages > Source** to **GitHub Actions**.
