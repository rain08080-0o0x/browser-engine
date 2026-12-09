import { ImportMeshAsync } from '@babylonjs/core/Loading/sceneLoader';
import '@babylonjs/loaders/glTF/2.0';
import type { Asset, AssetFiles } from './project';
import type { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { SceneData, Transform } from './project';

export function applyTransform(node: TransformNode, transform: Transform) {
  node.position.copyFromFloats(...transform.position);
  node.rotation.copyFrom(Vector3.FromArray(transform.rotation).scale(Math.PI / 180));
  node.rotationQuaternion = null;
  node.scaling.copyFromFloats(...transform.scale);
}

export function createScene(
  engine: Engine, data: SceneData, movement: () => Vector3, editing: boolean, assets: Asset[], files: AssetFiles,
) {
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.09, 0.13, 0.20, 1);
  const nodes = new Map<string, TransformNode>();
  const cameras = new Map<string, FreeCamera>();
  const pending: Promise<unknown>[] = [];
  let disposed = false;
  const updates: Array<(seconds: number) => void> = [];
  try {
    for (const source of data.nodes) {
      const node = new TransformNode(source.id, scene);
      nodes.set(source.id, node);
      applyTransform(node, source.transform);
      for (const component of source.components) {
        switch (component.type) {
          case 'camera': {
            const camera = new FreeCamera(source.id, Vector3.Zero(), scene);
            camera.parent = node;
            cameras.set(source.id, camera);
            break;
          }
          case 'light': {
            const light = new HemisphericLight(source.id, Vector3.Up(), scene);
            light.parent = node;
            light.intensity = 0.9;
            break;
          }
          case 'mesh': {
            if (component.primitive === 'model') {
              const asset = assets.find(item => item.id === component.assetId)!;
              const bytes = files[asset.sha256];
              if (!bytes) throw new Error(`モデル素材がありません: ${asset.name}`);
              pending.push(ImportMeshAsync(bytes, scene, { pluginExtension: '.glb' }).then(result => {
                if (disposed) return;
                for (const mesh of result.meshes) {
                  if (!mesh.parent) mesh.parent = node;
                  mesh.metadata = { ...mesh.metadata, nodeId: source.id };
                }
              }));
              break;
            }
            const box = component.primitive === 'box';
            const mesh = box ? CreateBox(source.id, {}, scene) :
              CreateGround(source.id, { width: 24, height: 24 }, scene);
            mesh.parent = node;
            mesh.metadata = { nodeId: source.id };
            const material = new StandardMaterial(source.id, scene);
            material.diffuseColor = Color3.FromHexString(box ? '#FFAA54' : '#476483');
            mesh.material = material;
            break;
          }
          case 'keyboardMovement':
            if (!editing) updates.push(seconds => {
              node.position.addInPlace(movement().scaleInPlace(seconds * component.speed));
            });
            break;
        }
      }
    }
    for (const source of data.nodes) {
      if (source.parentId !== null) nodes.get(source.id)!.parent = nodes.get(source.parentId)!;
    }
    scene.activeCamera = cameras.get(data.activeCameraId)!;
    return {
      scene, nodes, ready: Promise.all(pending),
      update(seconds: number) { for (const step of updates) step(seconds); },
      dispose() { disposed = true; updates.length = 0; scene.dispose(); nodes.clear(); },
    };
  } catch (error) {
    disposed = true;
    void Promise.allSettled(pending);
    scene.dispose();
    throw error;
  }
}
