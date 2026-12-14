import { readFile, writeFile } from 'node:fs/promises';
import { unzipSync } from 'fflate';
import { signAndroidPackage } from '../src/android-sign.ts';
import { addProjectToTemplate } from '../src/windows-zip.ts';

const [templatePath, archivePath, destination] = process.argv.slice(2);
const template = new Blob([await readFile(templatePath)]);
const archive = unzipSync(await readFile(archivePath));
const project = JSON.parse(new TextDecoder().decode(archive['project.json']));
const files = Object.fromEntries(project.assets.map(asset => [asset.sha256, archive['assets/' + asset.sha256]]));
const store = new Map();
Object.defineProperty(globalThis, 'localStorage', {
  value: { getItem: key => store.get(key), setItem: (key, value) => store.set(key, value) },
});
const signal = new AbortController().signal;
const unsigned = await addProjectToTemplate(template, project, files, signal, 'assets/www/', true);
const apk = await signAndroidPackage(unsigned, signal);
const packaged = unzipSync(new Uint8Array(await apk.arrayBuffer()));
if (!packaged['assets/www/index.html'] || !packaged['AndroidManifest.xml'] ||
    JSON.parse(new TextDecoder().decode(packaged['assets/www/game.json'])).name !== project.name ||
    project.assets.some(asset => packaged['assets/www/assets/' + asset.sha256]?.length !== asset.size)) {
  throw new Error('Android game files are incomplete.');
}
await writeFile(destination, new Uint8Array(await apk.arrayBuffer()));
