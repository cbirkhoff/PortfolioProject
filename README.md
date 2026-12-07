# Portfolio

Personal portfolio for Cameron Pota Birkhoff, built with [Astro](https://astro.build) as a static site and deployed to GitHub Pages.

## Commands

```sh
npm install      # install dependencies
npm run dev      # start the dev server
npm run build    # build to dist/
npm run check    # type-check
```

## Adding a project

1. Drop the screenshots into `src/assets/projects/`.
2. Add an entry to `src/data/projects.yaml` (`id`, `order`, `title`, `description`, `tech`, `details`, optional `github` and `images`). The `id` becomes the URL: `/projects/<id>/`.
3. Tech tag colors live in `src/lib/tech.ts`; unknown tags use the default color.

Personal info, bio, skills and links are in `src/data/site.yaml`.

## Deployment

Pushing to `master` runs `.github/workflows/deploy.yml`. In the repository settings, set **Pages > Source** to **GitHub Actions**.
