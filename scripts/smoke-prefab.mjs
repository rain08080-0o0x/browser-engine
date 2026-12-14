import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';
import { archiveProject, parseArchive } from '../src/archive.ts';
import { detachPrefab, findPrefab, placePrefab, registerPrefab, resetPrefabOverrides, updatePrefab } from '../src/prefab.ts';
import { parseProject, runtimeProject, serializeProject, validateEditorProject } from '../src/project.ts';
import { addNode } from '../src/scene-edit.ts';

let project = parseProject(JSON.parse(await readFile('src/demo.json', 'utf8')));
const sceneId = project.startSceneId;
const gameScene = () => project.scenes.find(scene => scene.id === sceneId);
const root = gameScene().nodes.find(node => node.id === 'actor');
const childId = addNode(gameScene(), 'box');
gameScene().nodes.find(node => node.id === childId).parentId = root.id;
root.components.push(
  { type: 'material', color: '#ffaa54' },
  { type: 'script', source: 'function onStart() {}', properties: { target: { nodeId: childId }, speed: 4 } },
);
const backup = JSON.stringify(project);
registerPrefab(project, gameScene(), 'actor', '敵');
const defId = project.prefabs.definitions[0].id;
const other = { id: 'second', name: '別シーン', activeCameraId: '', nodes: [] };
other.activeCameraId = addNode(other, 'camera');
project.scenes.push(other);
const second = placePrefab(project, other, defId, null);
const copy = placePrefab(project, gameScene(), defId, null, findPrefab(project, sceneId, 'actor').instance);
project = validateEditorProject(project);
const script = (scene, id) => scene.nodes.find(node => node.id === id).components.find(c => c.type === 'script');
const getSecond = () => project.scenes.find(scene => scene.id === other.id);
const secondChild = script(getSecond(), second).properties.target.nodeId;
assert.notEqual(secondChild, childId);
assert.notEqual(script(gameScene(), copy).properties.target.nodeId, childId);
assert.equal(gameScene().nodes.find(n => n.id === childId).parentId, 'actor');
script(getSecond(), second).properties.speed = 6;
project = validateEditorProject(project);

const definition = structuredClone(project.prefabs.definitions[0]);
definition.nodes.find(node => node.id === 'actor').components.find(c => c.type === 'material').color = '#118833';
script(definition, 'actor').properties.speed = 4.5;
updatePrefab(project, definition);
project = validateEditorProject(project);
assert.equal(script(getSecond(), second).properties.speed, 6);
assert.equal(script(getSecond(), second).properties.target.nodeId, secondChild);
assert.equal(script(gameScene(), 'actor').properties.speed, 4.5);
assert.equal(getSecond().nodes.find(node => node.id === second).components.find(c => c.type === 'material').color, '#118833');

const saved = archiveProject(project, {});
const author = JSON.parse(strFromU8(unzipSync(saved)['project.json']));
assert.equal(author.schemaVersion, 2);
assert(!author.scenes.some(scene => scene.nodes.some(node => node.id === childId || node.id === second)));
project = (await parseArchive(saved)).project;
assert.equal(script(getSecond(), second).properties.target.nodeId, secondChild);
const exported = runtimeProject(project);
assert.equal(exported.prefabs, undefined);
assert.equal(script(exported.scenes.find(scene => scene.id === other.id), second).properties.target, secondChild);
assert.equal(JSON.stringify(serializeProject(parseProject(JSON.parse(backup)))).includes('prefabInstances'), false);

const rejected = structuredClone(project);
const rejectedDefinition = structuredClone(rejected.prefabs.definitions[0]);
rejectedDefinition.nodes = rejectedDefinition.nodes.filter(node => node.id !== childId);
assert.throws(() => updatePrefab(rejected, rejectedDefinition));
const changed = structuredClone(project);
changed.scenes.find(scene => scene.id === other.id).nodes.find(node => node.id === secondChild).parentId = null;
assert.throws(() => validateEditorProject(changed), /リンクを解除/);

const { instance } = findPrefab(project, other.id, second);
resetPrefabOverrides(project, getSecond(), instance.id);
project = validateEditorProject(project);
assert.equal(script(getSecond(), second).properties.speed, 4.5);
detachPrefab(project, instance.id);
project = validateEditorProject(project);
assert.equal(findPrefab(project, other.id, second), undefined);
assert.equal(script(getSecond(), second).properties.target.nodeId, secondChild);
console.log('Prefab registration, cross-scene propagation, stable references, overrides, archives and runtime output passed.');
