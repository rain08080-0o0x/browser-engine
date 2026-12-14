import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createCppCompiler } from '../src/cpp-compiler.ts';
import { prepareCppProject } from '../src/prepare-cpp-project.ts';

const compiler = await createCppCompiler(await readFile('src/browser_engine.hpp', 'utf8'));
await assert.rejects(compiler('void onStart() {\n  missingFunction();\n}'), /Script\.cpp:2:\d+/);
const project = JSON.parse(await readFile('src/demo.json', 'utf8'));
const actor = project.scenes[0].nodes.find(node => node.id === 'actor');
actor.components.push({
  type: 'script', language: 'cpp', properties: {},
  source: 'void onStart() { engine::log("C++ OK"); }',
});
const prepared = await prepareCppProject(project, {}, new AbortController().signal, () => {}, compiler);
const script = prepared.project.scenes[0].nodes.find(node => node.id === actor.id)
  .components.find(component => component.type === 'script');
const asset = prepared.project.assets.find(entry => entry.id === script.assetId);
assert(asset);
assert.equal(project.assets.length, 0);
assert(!actor.components.find(component => component.type === 'script').assetId);
const memory = new WebAssembly.Memory({ initial: 2, maximum: 64 });
let message;
const { instance } = await WebAssembly.instantiate(prepared.files[asset.sha256], {
  env: { memory },
  engine: { log(pointer, length) { message = new TextDecoder().decode(new Uint8Array(memory.buffer, pointer, length)); } },
});
instance.exports.onStart();
assert.equal(message, 'C++ OK');
console.log('C++ diagnostics, compiled asset and engine ABI verified.');
