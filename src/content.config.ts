import { defineCollection } from 'astro:content';
import { file } from 'astro/loaders';
import { z } from 'astro/zod';

const site = defineCollection({
  loader: file('src/data/site.yaml'),
  schema: z.object({
    name: z.string(),
    role: z.string(),
    tagline: z.string(),
    bio: z.array(z.string()),
    skills: z.array(z.string()),
    links: z.object({
      github: z.url(),
      email: z.email(),
      resume: z.string(),
    }),
  }),
});

const projects = defineCollection({
  loader: file('src/data/projects.yaml'),
  schema: ({ image }) =>
    z.object({
      order: z.number(),
      title: z.string(),
      description: z.string(),
      tech: z.array(z.string()),
      details: z.array(z.string()),
      github: z.url().optional(),
      images: z.array(z.object({ src: image(), alt: z.string() })).default([]),
    }),
});

export const collections = { site, projects };
