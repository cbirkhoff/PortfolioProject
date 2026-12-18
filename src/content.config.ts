import { defineCollection } from 'astro:content';
import { file, glob } from 'astro/loaders';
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

const tokens = z.object({ input: z.number(), output: z.number(), cacheRead: z.number(), cacheWrite: z.number() });

const aiSessions = defineCollection({
  loader: glob({ pattern: '*.json', base: './ai-usage/sessions' }),
  schema: z.object({
    schema: z.union([z.literal(1), z.literal(2)]),
    sessionId: z.string(),
    startedAt: z.string(),
    endedAt: z.string(),
    wallMinutes: z.number(),
    activeMinutes: z.number(),
    entrypoint: z.string().nullable(),
    claudeCodeVersion: z.string().nullable(),
    branches: z.array(z.string()),
    prompts: z.number(),
    requests: z.number(),
    tokens: z.object({ main: tokens, subagents: tokens }),
    subagents: z.number(),
    toolCalls: z.record(z.string(), z.number()),
    costUSD: z.number().nullable(),
    costSource: z.enum(['tokens', 'checkpoint']).nullish(),
    pricingAsOf: z.string().nullish(),
    unpricedRequests: z.number().optional(),
    linesAdded: z.number().nullable(),
    linesRemoved: z.number().nullable(),
  }),
});

export const collections = { site, projects, aiSessions };
