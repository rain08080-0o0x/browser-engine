import { packager } from '@electron/packager';
import { cp, copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

import { parseArchive } from '../src/archive.ts';
import { parseProject, runtimeProject } from '../src/project.ts';
import { needsCpp, prepareCppProject } from '../src/prepare-cpp-project.ts';
import { needsCSharp, prepareCSharpProject } from '../src/prepare-csharp-project.ts';

const template = process.argv[2] === '--template';
const projectPath = template ? 'src/demo.json' : process.argv[2] ?? 'src/demo.json';
const imported = projectPath.toLowerCase().endsWith('.zip');
let { project, files } = imported
  ? await parseArchive(await readFile(projectPath))
  : { project: parseProject(JSON.parse(await readFile(projectPath, 'utf8'))), files: {} };
project = runtimeProject(project);
if (!imported && project.assets.length) throw new Error('Use a project ZIP for projects with assets.');
if (!template && needsCSharp(project)) {
  const { createCSharpCompiler } = await import('../src/csharp-compiler.ts');
  const compiler = await createCSharpCompiler(await readFile(new URL(
    import.meta.resolve('@repomix/tree-sitter-wasms/out/tree-sitter-c_sharp.wasm'))));
  project = await prepareCSharpProject(project, new AbortController().signal, message => console.log(message), compiler);
}
if (!template && needsCpp(project)) {
  const { createCppCompiler } = await import('../src/cpp-compiler.ts');
  const compiler = await createCppCompiler(await readFile('src/browser_engine.hpp', 'utf8'));
  ({ project, files } = await prepareCppProject(project, files, new AbortController().signal,
    message => console.log(message), compiler));
}
const electron = JSON.parse(await readFile('node_modules/electron/package.json', 'utf8'));
const output = resolve('out');
await mkdir(output, { recursive: true });
const staging = await mkdtemp(join(output, 'packaging-'));
try {
  await cp('dist', join(staging, 'dist'), {
    recursive: true,
    filter: source => resolve(source) !== resolve('dist/compiler'),
  });
  if (!template) await writeFile(join(staging, 'dist/game.json'), JSON.stringify(project));
  await mkdir(join(staging, 'dist', 'assets'), { recursive: true });
  for (const [hash, bytes] of Object.entries(files)) {
    await writeFile(join(staging, 'dist', 'assets', hash), bytes);
  }
  await copyFile('desktop/main.cjs', join(staging, 'main.cjs'));
  await writeFile(join(staging, 'package.json'), JSON.stringify({
    name: 'browser-engine-demo', version: '0.1.0', main: 'main.cjs',
  }));
  const [directory] = await packager({
    dir: staging, name: 'BrowserEngineDemo', platform: 'win32', arch: 'x64',
    electronVersion: electron.version, out: output, overwrite: true, asar: false,
    win32metadata: process.platform === 'win32' ? { ProductName: 'Browser Engine Demo' } : undefined,
  });
  const bundle = join(staging, 'bundle');
  const runtime = join(bundle, 'runtime');
  const licenses = join(bundle, 'licenses');
  await mkdir(licenses, { recursive: true });
  await rename(directory, runtime);
  for (const name of await readdir(runtime)) {
    if (/^LICENSE/i.test(name)) await rename(join(runtime, name), join(licenses, name));
  }
  execFileSync('go', ['build', '-trimpath', '-ldflags=-H=windowsgui -s -w',
    '-o', join(bundle, 'BrowserEngineDemo.exe'), 'desktop/launcher.go'], {
    env: { ...process.env, GOOS: 'windows', GOARCH: 'amd64', CGO_ENABLED: '0' }, stdio: 'inherit',
  });
  const archive = join(output, template ? 'BrowserEngineTemplate-win-x64.zip' : 'BrowserEngineDemo-win-x64.zip');
  await rm(archive, { force: true });
  if (process.platform === 'win32') {
    execFileSync('tar.exe', ['-a', '-c', '-f', archive, '-C', bundle, '.'], { stdio: 'inherit' });
  } else {
    execFileSync('zip', ['-qr', archive, '.'], { cwd: bundle, stdio: 'inherit' });
  }
  console.log(archive);
} finally {
  await rm(staging, { recursive: true, force: true });
}
