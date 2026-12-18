import { defineCollection } from 'astro:content';
import { file } from 'astro/loaders';
import { z } from 'astro/zod';

const site = defineCollection({
  loader: file('src/data/site.yaml'),
  schema: z.object({
    name: z.string(),
    title: z.string(),
    description: z.string(),
  }),
});

const projects = defineCollection({
  loader: file('src/data/projects.yaml'),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      tagline: z.string(),
      description: z.string(),
      tech: z.array(z.string()),
      details: z.array(z.string()),
      images: z.array(z.object({ src: image(), alt: z.string() })).min(1),
    }),
});

export const collections = { site, projects };
