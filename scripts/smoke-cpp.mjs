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

// Portable includes from the Naraku prototype and the shared first-party DX22 code.
const headers = [
  'algorithm', 'assert.h', 'cctype', 'cfloat', 'cmath', 'cstdarg', 'cstddef', 'cstdint', 'cstdio',
  'cstdlib', 'cstring', 'ctime', 'fstream', 'functional', 'map', 'math.h', 'memory', 'queue',
  'set', 'sstream', 'stdarg.h', 'stdio.h', 'string', 'unordered_map', 'unordered_set', 'vector',
];
const source = headers.map(header => `#include <${header}>`).join('\n') + `
std::map<std::string, int> counts{{"crystals", 2}};

void onStart() {
  std::vector<int> values{3, 1, 2};
  std::sort(values.begin(), values.end());
  std::queue<int> pending;
  pending.push(values.front());
  std::set<int> unique(values.begin(), values.end());
  std::unordered_map<std::string, int> bonus{{"extra", 4}};
  std::unordered_set<std::string> visited{"gate"};
  std::function<int(int)> square = [](int x) { return x * x; };
  auto total = std::make_unique<int>(counts.at("crystals") + pending.front() + unique.size()
    + bonus.at("extra") + visited.count("gate") + square(2) + std::sqrt(9.0));
  std::ostringstream output;
  output << "STL " << *total;
  engine::log(output.str().c_str());
  std::printf("PRINTF %zu\\n", std::strlen("abc"));
  std::ifstream hostFile("/etc/passwd");
  engine::log(hostFile.is_open() ? "UNEXPECTED HOST ACCESS" : "NO HOST FILES");
}

void onUpdate(double) {
  counts["crystals"] += 1;
  engine::log(std::to_string(counts.at("crystals")).c_str());
}
`;
const moduleWithStl = await compiler(source);
const received = [];
globalThis.self = { postMessage: data => received.push(data) };
await import('../src/wasm-script-worker.ts');
await self.onmessage({ data: { kind: 'init', source: moduleWithStl, properties: {}, spawnPrefix: 'test' } });
assert.deepEqual(received.shift(), { commands: [] });
await self.onmessage({ data: { kind: 'event', name: 'onStart', payload: {} } });
assert.deepEqual(received.shift()?.commands?.map(command => command.text), ['STL 18', 'PRINTF 3', 'NO HOST FILES']);
for (const expected of ['3', '4']) {
  await self.onmessage({ data: { kind: 'event', name: 'onUpdate', payload: { argument: 1 / 60 } } });
  assert.deepEqual(received.shift()?.commands?.map(command => command.text), [expected]);
}
console.log('Naraku C++ headers, libc++ operations, global map, logging and WASI isolation verified.');

const combat = await compiler(`void onStart() {
  engine::raycast("swing", 0, 1, 0, 0, 0, 1, 2, engine::QueryFilter::Actors);
  engine::saveData("wins", "1");
}
void onQueryResult() {
  if (engine::queryHitCount() == 1) engine::log("hit");
}
void onSaveResult() {
  char status[8];
  if (engine::saveStatus(status, sizeof status) == 5) engine::log("saved");
}`);
await import('../src/wasm-script-worker.ts?combat');
await self.onmessage({ data: { kind: 'init', source: combat, properties: {}, spawnPrefix: 'test' } });
assert.deepEqual(received.shift(), { commands: [] });
await self.onmessage({ data: { kind: 'event', name: 'onStart', payload: {} } });
assert.deepEqual(received.shift()?.commands, [
  { type: 'raycast', id: 'swing', origin: [0, 1, 0], direction: [0, 0, 1], distance: 2, filter: 'actors' },
  { type: 'saveData', id: 'wins', value: '1' },
]);
await self.onmessage({ data: { kind: 'event', name: 'onQueryResult', payload: { hits: [{ id: 'enemy', distance: 1 }] } } });
assert.equal(received.shift()?.commands?.[0]?.text, 'hit');
await self.onmessage({ data: { kind: 'event', name: 'onSaveResult', payload: { save: { status: 'saved', value: '' } } } });
assert.equal(received.shift()?.commands?.[0]?.text, 'saved');
