import { getEntry } from 'astro:content';

export async function getSite() {
  const entry = await getEntry('site', 'site');
  if (!entry) throw new Error('Missing site entry in src/data/site.yaml');
  return entry.data;
}

export async function getProject(id: string) {
  const entry = await getEntry('projects', id);
  if (!entry) throw new Error(`Missing project "${id}" in src/data/projects.yaml`);
  return entry.data;
}
