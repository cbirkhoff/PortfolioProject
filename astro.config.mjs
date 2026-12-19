import { defineConfig, fontProviders } from 'astro/config';
import preact from '@astrojs/preact';

const variable = (name, cssVariable, file, weight) => ({
  provider: fontProviders.local(),
  name,
  cssVariable,
  fallbacks: ['system-ui', 'sans-serif'],
  options: {
    variants: [{ src: [`@fontsource-variable/${file}/files/${file}-latin-wght-normal.woff2`], weight, style: 'normal' }],
  },
});

export default defineConfig({
  site: 'https://cbirkhoff.github.io',
  base: '/PortfolioProject',
  trailingSlash: 'always',
  integrations: [preact()],
  // three.js loads on demand in its own chunk, so it is allowed to be large.
  vite: { build: { chunkSizeWarningLimit: 700 } },
  fonts: [
    variable('Inter Tight', '--font-inter-tight', 'inter-tight', '100 900'),
    variable('Inter', '--font-inter', 'inter', '100 900'),
  ],
});
