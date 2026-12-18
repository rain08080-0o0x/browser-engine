import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { createCSharpCompiler } from '../src/csharp-compiler.ts';
import { archiveProject, parseArchive } from '../src/archive.ts';
import { needsCSharp, prepareCSharpProject } from '../src/prepare-csharp-project.ts';
import { parseProject, runtimeProject } from '../src/project.ts';

const grammar = await readFile(new URL(import.meta.resolve('@repomix/tree-sitter-wasms/out/tree-sitter-c_sharp.wasm')));
const compile = await createCSharpCompiler(grammar);
const source = `using System;
public class GameScript
{
    private int jumps = 0;

    public void OnStart()
    {
        Engine.Log(Engine.Text("message", "C# ready"));
    }

    public void OnUpdate(double dt)
    {
        double[] axis = Engine.Input.Axis("Move");
        var speed = Engine.Number("speed", 3.0);
        Engine.SetMoveVelocity(axis[0] * speed, axis[1] * speed);
        if (Engine.Input.JustPressed("Jump"))
        {
            jumps++;
            Engine.Jump(0.8);
            Engine.Log($"Jump {jumps}");
        }
    }

    public void OnTriggerEnter(string otherId)
    {
        Engine.Log(otherId);
    }
}`;
const project = parseProject(JSON.parse(await readFile('src/demo.json', 'utf8')));
const actor = project.scenes[0].nodes.find(node => node.id === 'actor');
actor.components.push({ type: 'script', language: 'csharp', source, properties: { speed: 5, message: 'C# ready' } });
const signal = new AbortController().signal;
const saved = await parseArchive(archiveProject(project, {}));
const editable = runtimeProject(saved.project);
assert(needsCSharp(editable));
const prepared = await prepareCSharpProject(editable, signal, () => {}, compile);
const authored = editable.scenes[0].nodes.find(node => node.id === 'actor').components.find(c => c.type === 'script');
const script = prepared.scenes[0].nodes.find(node => node.id === 'actor').components.find(c => c.type === 'script');
assert.equal(authored.source, source);
assert.equal(authored.language, 'csharp');
assert.equal(script.assetId, undefined);
assert.equal(script.language, 'javascript');
assert(!needsCSharp(prepared));
const calls = [];
runInNewContext(script.source + '\nonStart(); onUpdate(1/60); onTriggerEnter("goal");', {
  properties: script.properties,
  api: {
    log: value => calls.push(value), jump: height => calls.push(height),
    input: { axis: () => [0.5, -1], justPressed: name => name === 'Jump' },
    setMoveVelocity: (x, z) => calls.push([x, z]),
  },
});
assert.deepEqual(calls, ['C# ready', [2.5, -5], 0.8, 'Jump 1', 'goal']);
assert.throws(() => compile('void OnStart() {\nEngine.Log(;\n}'), /Script\.cs:2:\d+/);
assert.throws(() => compile('void OnStart() { using var x = new System.IO.StreamReader("x"); }'), /Script\.cs:1:\d+/);
const legacy = structuredClone(editable);
legacy.scenes[0].nodes.find(node => node.id === 'actor').components.find(c => c.type === 'script').assetId = 'legacy';
legacy.assets.push({ id: 'legacy', name: 'legacy.wasm', kind: 'wasm', mime: 'application/wasm', size: 8, sha256: '0'.repeat(64) });
assert(!needsCSharp(parseProject(legacy)));
assert.deepEqual(await prepareCSharpProject(legacy, signal, () => {}, () => assert.fail('Compiled legacy asset')), legacy);
console.log('C# source archive, runtime preparation, lifecycle, properties, input, diagnostics and legacy asset preservation passed.');

const combat = compile(`void OnStart() {
  Engine.Raycast("swing", new[] {0.0, 1.0, 0.0}, new[] {0.0, 0.0, 1.0}, 2, "actors");
  Engine.SaveData("wins", "1");
}
void OnQueryResult(string key) { Engine.Log(key); }
void OnSaveResult(string key) { Engine.Log(Engine.SaveStatus()); }`);
const effects = [];
runInNewContext(combat + '\nonStart(); onQueryResult("swing"); onSaveResult("wins");', {
  properties: {},
  api: { raycast: (key, _origin, _direction, distance, filter) => effects.push([key, distance, filter]),
    saveData: (key, value) => effects.push([key, value]), log: value => effects.push(value), saveStatus: () => 'saved' },
});
assert.deepEqual(effects, [['swing', 2, 'actors'], ['wins', '1'], 'swing', 'saved']);
