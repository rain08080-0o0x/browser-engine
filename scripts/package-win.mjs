import { packager } from '@electron/packager';
import { cp, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

import { parseProject } from '../src/project.ts';

const projectPath = process.argv[2] ?? 'src/demo.json';
const project = parseProject(JSON.parse(await readFile(projectPath, 'utf8')));
const electron = JSON.parse(await readFile('node_modules/electron/package.json', 'utf8'));
const staging = await mkdtemp(join(tmpdir(), 'browser-engine-'));
const output = resolve('out');
try {
  await mkdir(output, { recursive: true });
  await cp('dist', join(staging, 'dist'), { recursive: true });
  await writeFile(join(staging, 'dist/game.json'), JSON.stringify(project));
  await copyFile('desktop/main.cjs', join(staging, 'main.cjs'));
  await writeFile(join(staging, 'package.json'), JSON.stringify({
    name: 'browser-engine-demo', version: '0.1.0', main: 'main.cjs',
  }));
  const [directory] = await packager({
    dir: staging, name: 'BrowserEngineDemo', platform: 'win32', arch: 'x64',
    electronVersion: electron.version, out: output, overwrite: true, asar: false,
    win32metadata: process.platform === 'win32' ? { ProductName: 'Browser Engine Demo' } : undefined,
  });
  const archive = join(output, 'BrowserEngineDemo-win-x64.zip');
  await rm(archive, { force: true });
  if (process.platform === 'win32') {
    execFileSync('tar.exe', ['-a', '-c', '-f', archive, '-C', directory, '.'], { stdio: 'inherit' });
  } else {
    execFileSync('zip', ['-qr', archive, '.'], { cwd: directory, stdio: 'inherit' });
  }
  console.log(archive);
} finally {
  await rm(staging, { recursive: true, force: true });
}
