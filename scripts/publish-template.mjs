import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const version = process.env.VITE_WINDOWS_TEMPLATE_VERSION ?? 'development';
if (!/^[a-z0-9-]+$/.test(version)) throw new Error('Invalid template version.');
const directory = join('dist', 'windows', version);
await mkdir(directory, { recursive: true });

const parts = [];
let size = 0;
const stream = createReadStream('out/BrowserEngineTemplate-win-x64.zip', { highWaterMark: 16 * 1024 * 1024 });
for await (const bytes of stream) {
  const name = `part-${parts.length}.bin`;
  await writeFile(join(directory, name), bytes);
  parts.push({ size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
  size += bytes.length;
}
await writeFile(join(directory, 'manifest.json'), JSON.stringify({ format: 1, target: 'win-x64', size, parts }));
