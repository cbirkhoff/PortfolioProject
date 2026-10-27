# Portfolio

Personal portfolio built with [Astro](https://astro.build). Projects are Markdown files, so adding one does not need any code changes.

## Development

Requires Node 22.

```sh
npm install
npm run dev      # local dev server
npm run check    # type and content checks
npm run build    # static build into dist/
```

## Adding a project

Create one Markdown file in `src/content/projects/`. The file name becomes the URL (`maze-game.md` is served at `/projects/maze-game/`). Put images in `src/assets/projects/<project>/` and reference them with relative paths.

```md
---
title: Project name
summary: One line description.
tech: [Python, Astro]
links:
  repo: https://github.com/cbirkhoff/example   # optional
  demo: https://example.com                    # optional
startDate: 2025-01-01
endDate: 2025-06-01                            # optional
order: 3                                       # position on the home page
cover:                                         # optional
  src: ../../assets/projects/example/cover.png
  alt: Describe the image
images:                                        # optional
  - src: ../../assets/projects/example/shot.png
    alt: Describe the image
    caption: Optional caption
draft: false                                   # true hides the project
---

The project write-up in Markdown.
```

The schema is in `src/content.config.ts`; the build fails if a field is missing or invalid.

## Deploying

`.github/workflows/deploy.yml` runs on every push and pull request. It installs dependencies, runs `npm run check`, and builds the site. The deploy job publishes to GitHub Pages only for pushes to `main` in the `cbirkhoff/cbirkhoff.github.io` repository. Every other repository or branch only builds.
