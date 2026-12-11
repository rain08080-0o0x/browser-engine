import { createPhysics } from './physics';
import type { GameAction } from './project';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { ImportMeshAsync } from '@babylonjs/core/Loading/sceneLoader';
import '@babylonjs/loaders/glTF/2.0';
import '@babylonjs/loaders/glTF/glTFFileLoader';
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
import type { SceneData, Transform } from './project';

export function applyTransform(node: TransformNode, transform: Transform) {
  node.position.copyFromFloats(...transform.position);
  node.rotation.copyFrom(Vector3.FromArray(transform.rotation).scale(Math.PI / 180));
  node.rotationQuaternion = null;
  node.scaling.copyFromFloats(...transform.scale);
}

export function createScene(
  engine: Engine, data: SceneData, movement: () => Vector3, editing: boolean, assets: Asset[], files: AssetFiles, dispatch: (actions: readonly GameAction[]) => void,
  onTrigger: (trigger: string, actor: string) => void,
  scriptedVelocity: (id: string) => Vector3 | undefined,
) {
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.09, 0.13, 0.20, 1);
  const nodes = new Map<string, TransformNode>();
  const cameras = new Map<string, FreeCamera>();
  const urls: string[] = [];
  const shadowCasters = new Set<AbstractMesh>();
  let shadow: ShadowGenerator | undefined;
  const pending: Promise<unknown>[] = [];
  let disposed = false;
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
            const light = component.kind === 'directional'
              ? new DirectionalLight(source.id, new Vector3(0.4, -1, 0.3), scene)
              : new HemisphericLight(source.id, Vector3.Up(), scene);
            light.parent = node;
            light.intensity = component.intensity ?? 0.9;
            if (component.color) light.diffuse = Color3.FromHexString(component.color);
            if (light instanceof DirectionalLight && component.shadows && !shadow) {
              shadow = new ShadowGenerator(1024, light);
              shadow.usePercentageCloserFiltering = true;
            }
            break;
          }
          case 'mesh': {
            const settings = source.components.find(item => item.type === 'material');
            const makeMaterial = () => {
              const material = new PBRMaterial(source.id, scene);
              material.albedoColor = Color3.FromHexString(settings?.color ??
                (component.primitive === 'box' ? '#FFAA54' : component.primitive === 'ground' ? '#476483' : '#FFFFFF'));
              material.metallic = settings?.metallic ?? 0;
              material.roughness = settings?.roughness ?? 0.8;
              const texture = assets.find(asset => asset.id === settings?.textureId);
              if (texture && files[texture.sha256]) {
                const url = URL.createObjectURL(new Blob([files[texture.sha256]], { type: texture.mime }));
                urls.push(url);
                material.albedoTexture = new Texture(url, scene);
              }
              return material;
            };
            const customMaterial = settings ? makeMaterial() : undefined;
            function decorate(mesh: AbstractMesh) {
              mesh.metadata = { ...mesh.metadata, nodeId: source.id };
              mesh.receiveShadows = settings?.receiveShadows ?? true;
              if (settings?.castShadows ?? true) {
                shadowCasters.add(mesh);
                shadow?.addShadowCaster(mesh, false);
              }
              if (customMaterial) mesh.material = customMaterial;
            }
            if (component.primitive === 'model') {
              const asset = assets.find(item => item.id === component.assetId)!;
              const bytes = files[asset.sha256];
              if (!bytes) throw new Error(`モデル素材がありません: ${asset.name}`);
              pending.push(ImportMeshAsync(bytes, scene, { pluginExtension: '.glb' }).then(result => {
                if (disposed) return;
                for (const mesh of result.meshes) {
                  if (!mesh.parent) mesh.parent = node;
                  decorate(mesh);
                }
                for (const animation of result.animationGroups) animation.stop();
                if (component.animation) {
                  const { clip, loop, speed } = component.animation;
                  result.animationGroups.find(group => group.name === clip)?.start(loop, speed);
                }
              }));
              break;
            }
            const box = component.primitive === 'box';
            const mesh = box ? CreateBox(source.id, {}, scene) :
              CreateGround(source.id, { width: 24, height: 24 }, scene);
            mesh.parent = node;
            decorate(mesh);
            mesh.material = customMaterial ?? makeMaterial();
            break;
          }
          case 'material':
          case 'keyboardMovement':
          case 'collider':
          case 'script':
          case 'audio':
          case 'ui':
            break;
        }
      }
    }
    for (const source of data.nodes) {
      if (source.parentId !== null) nodes.get(source.id)!.parent = nodes.get(source.parentId)!;
    }
    if (shadow) {
      for (const mesh of shadowCasters) {
        if (!shadow.getShadowMap()?.renderList?.includes(mesh)) shadow.addShadowCaster(mesh, false);
      }
    }
    scene.activeCamera = cameras.get(data.activeCameraId)!;
    const step = editing ? () => {} : createPhysics(data, nodes, movement, scriptedVelocity, dispatch, onTrigger);
    return {
      scene, nodes, cameras, ready: Promise.all(pending),
      update: step,
      dispose() { disposed = true; scene.dispose(); nodes.clear(); for (const url of urls) URL.revokeObjectURL(url); },
    };
  } catch (error) {
    disposed = true;
    void Promise.allSettled(pending);
    scene.dispose();
    for (const url of urls) URL.revokeObjectURL(url);
    throw error;
  }
}
