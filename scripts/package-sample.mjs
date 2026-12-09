import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { archiveProject } from '../src/archive.ts';
import { parseProject } from '../src/project.ts';

const source = new URL('../src/samples/island/', import.meta.url);
const project = parseProject(JSON.parse(await readFile(new URL('project.json', source), 'utf8')));
const files = Object.fromEntries(await Promise.all(project.assets.map(async asset => [
  asset.sha256, await readFile(new URL(asset.name, source)),
])));
await mkdir('out', { recursive: true });
await writeFile('out/IslandBeacon-project.zip', archiveProject(project, files));
