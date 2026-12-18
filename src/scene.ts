import { createCharacterPhysics, loadCharacterPhysics } from './character-physics';
import { createFollowCamera } from './follow-camera';
import { createSceneAnimations, type AnimationRequest } from './scene-animation';
import { createSceneQueries, type SceneQuery } from './scene-queries';
import type { InputSnapshot } from './input-config';
import { createPhysics } from './physics';
import type { GameAction } from './project';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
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
import type { SceneData, SceneNode, Transform } from './project';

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
  report: (message: string, id: string) => void,
  onAnimationEnd: (id: string, clip: string) => void = () => {},
) {
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.09, 0.13, 0.20, 1);
  const nodes = new Map<string, TransformNode>();
  const cameras = new Map<string, FreeCamera>();
  let shadow: ShadowGenerator | undefined;
  const shadowCasters = new Set<AbstractMesh>();
  const sources = new Map<string, SceneNode>();
  const advancedRemovals = new Map<string, () => void>();
  const followers = new Map<string, ReturnType<typeof createFollowCamera>>();
  let advanced: ReturnType<typeof createCharacterPhysics> | undefined;
  let disposed = false;
  const cleanup = new Map<string, () => void>();
  let animationsPaused = false;
  const physics = editing ? undefined : createPhysics(movement, scriptedVelocity, dispatch, onTrigger);
  const animations = createSceneAnimations(onAnimationEnd);
  const loadingModels = new Set<string>();
  const pendingAnimation = new Map<string, AnimationRequest | null>();
  let queries: Promise<ReturnType<typeof createSceneQueries> | undefined> | undefined;
  let queryWorld: ReturnType<typeof createSceneQueries> | undefined;

  function* colliderBounds() { yield* physics?.bounds() ?? []; yield* advanced?.bounds() ?? []; }

  function playAnimation(id: string, request: AnimationRequest) {
    if (loadingModels.has(id)) pendingAnimation.set(id, request);
    else if (nodes.has(id) && !animations.play(id, request)) report(`アニメーションが見つかりません: ${request.clip}`, id);
  }

  function add(source: SceneNode) {
    const node = new TransformNode(source.id, scene);
    const tasks: Promise<unknown>[] = [];
    const release: Array<() => void> = [];
    let removed = false;
    const remove = () => {
      if (removed) return;
      removed = true;
      cleanup.delete(source.id);
      nodes.delete(source.id);
      sources.delete(source.id);
      loadingModels.delete(source.id);
      pendingAnimation.delete(source.id);
      animations.remove(source.id);
      advancedRemovals.get(source.id)?.();
      advancedRemovals.delete(source.id);
      followers.delete(source.id);
      cameras.delete(source.id);
      // Release components before the transform so shared resources are not disposed recursively.
      for (const action of release.reverse()) action();
      node.dispose(true);
    };
    nodes.set(source.id, node);
    sources.set(source.id, source);
    cleanup.set(source.id, remove);
    try {
      applyTransform(node, source.transform);
      if (physics) release.push(physics.add(source, node));
      if (advanced) advancedRemovals.set(source.id, advanced.add(source, node));
      for (const component of source.components) {
        switch (component.type) {
          case 'camera': {
            const camera = new FreeCamera(source.id, Vector3.Zero(), scene);
            camera.parent = node;
            cameras.set(source.id, camera);
            release.push(() => camera.dispose());
            break;
          }
          case 'light': {
            const light = component.kind === 'directional'
              ? new DirectionalLight(source.id, new Vector3(0.4, -1, 0.3), scene)
              : new HemisphericLight(source.id, Vector3.Up(), scene);
            light.parent = node;
            release.push(() => light.dispose());
            light.intensity = component.intensity ?? 0.9;
            if (component.color) light.diffuse = Color3.FromHexString(component.color);
            if (light instanceof DirectionalLight && component.shadows && !shadow) {
              const generator = new ShadowGenerator(1024, light);
              shadow = generator;
              generator.usePercentageCloserFiltering = true;
              for (const mesh of shadowCasters) generator.addShadowCaster(mesh, false);
              release.push(() => { generator.dispose(); if (shadow === generator) shadow = undefined; });
            }
            break;
          }
          case 'mesh': {
            const settings = source.components.find(item => item.type === 'material');
            const makeMaterial = () => {
              const material = new PBRMaterial(source.id, scene);
              material.albedoColor = Color3.FromHexString(settings?.color ??
                (component.primitive === 'box' ? '#FFAA54' : component.primitive === 'ground' ? '#476483' : '#FFFFFF'));
              release.push(() => material.dispose(false, true));
              material.metallic = settings?.metallic ?? 0;
              material.roughness = settings?.roughness ?? 0.8;
              const texture = assets.find(asset => asset.id === settings?.textureId);
              if (texture && files[texture.sha256]) {
                const url = URL.createObjectURL(new Blob([files[texture.sha256]], { type: texture.mime }));
                release.push(() => URL.revokeObjectURL(url));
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
                release.push(() => { shadowCasters.delete(mesh); shadow?.removeShadowCaster(mesh, false); });
              }
              if (customMaterial) mesh.material = customMaterial;
            }
            if (component.primitive === 'model') {
              const asset = assets.find(item => item.id === component.assetId)!;
              const bytes = files[asset.sha256];
              if (!bytes) throw new Error(`モデル素材がありません: ${asset.name}`);
              loadingModels.add(source.id);
              tasks.push(LoadAssetContainerAsync(bytes, scene, { pluginExtension: '.glb' }).then(container => {
                if (removed) { container.dispose(); return; }
                container.addAllToScene();
                release.push(() => container.dispose());
                for (const mesh of container.meshes) {
                  if (!mesh.parent) mesh.parent = node;
                  decorate(mesh);
                }
                for (const animation of container.animationGroups) animation.stop();
                animations.add(source.id, node, container.animationGroups);
                const request = pendingAnimation.has(source.id) ? pendingAnimation.get(source.id) : component.animation;
                if (request && !animations.play(source.id, request)) report(`アニメーションが見つかりません: ${request.clip}`, source.id);
              }).finally(() => {
                if (removed) return;
                loadingModels.delete(source.id);
                pendingAnimation.delete(source.id);
              }));
              break;
            }
            const box = component.primitive === 'box';
            const mesh = box ? CreateBox(source.id, {}, scene) :
              CreateGround(source.id, { width: 24, height: 24 }, scene);
            mesh.parent = node;
            release.push(() => mesh.dispose());
            decorate(mesh);
            mesh.material = customMaterial ?? makeMaterial();
            break;
          }
          case 'material':
          case 'keyboardMovement':
          case 'characterController':
          case 'followCamera':
          case 'collider':
          case 'script':
          case 'audio':
          case 'ui':
            break;
        }
      }
      return Promise.all(tasks);
    } catch (error) {
      remove();
      void Promise.allSettled(tasks);
      throw error;
    }
  }
  const pending: Promise<unknown>[] = [];
  function dispose() {
    disposed = true;
    for (const remove of cleanup.values()) remove();
    advanced?.dispose();
    queryWorld?.dispose();
    scene.dispose();
  }
  try {
    for (const source of data.nodes) pending.push(add(source));
    for (const source of data.nodes) {
      if (source.parentId !== null) nodes.get(source.id)!.parent = nodes.get(source.parentId)!;
    }
    scene.activeCamera = cameras.get(data.activeCameraId)!;
    const needsAdvanced = !editing && data.nodes.some(node => node.components.some(component =>
      component.type === 'characterController' || component.type === 'followCamera'));
    const advancedReady = needsAdvanced ? loadCharacterPhysics().then(rapier => {
      if (disposed) return;
      advanced = createCharacterPhysics(rapier, scriptedVelocity, onTrigger, dispatch);
      for (const source of sources.values()) {
        const node = nodes.get(source.id)!;
        advancedRemovals.set(source.id, advanced.add(source, node));
        const follow = source.components.find(component => component.type === 'followCamera');
        const camera = cameras.get(source.id);
        if (follow && camera) followers.set(source.id, createFollowCamera(camera, node, follow,
          () => nodes.get(follow.targetId), () => report('追従対象が見つかりません。', source.id)));
      }
    }) : undefined;
    if (advancedReady) pending.push(advancedReady);
    return {
      scene, nodes, cameras,
      get simulationReady() { return !needsAdvanced || advanced !== undefined; },
      colliderBounds, playAnimation,
      stopAnimation(id: string) {
        if (loadingModels.has(id)) pendingAnimation.set(id, null);
        else animations.stop(id);
      },
      async query(request: SceneQuery, id: string) {
        queries ??= loadCharacterPhysics().then(rapier => {
          if (disposed) return undefined;
          return queryWorld = createSceneQueries(rapier);
        }).catch(error => { queries = undefined; throw error; });
        const world = await queries;
        await advancedReady;
        if (!world || disposed) return [];
        world.sync(colliderBounds());
        return world.query(request, id);
      },
      setPaused(paused: boolean) {
        if (animationsPaused === paused) return;
        animationsPaused = paused;
        scene.animationTimeScale = 0;
        if (!paused) scene.onAfterRenderObservable.addOnce(() => {
          if (!animationsPaused) scene.animationTimeScale = 1;
        });
      },
      stepAnimations(seconds: number) {
        for (const group of scene.animationGroups) animations.step(group, seconds);
      },
      ready: Promise.all(pending),
      add,
      remove(id: string) { cleanup.get(id)?.(); },
      grounded: (id: string) => advanced?.has(id) ? advanced.grounded(id) : physics?.grounded(id) ?? false,
      jump(id: string, height: number) {
        if (advanced?.has(id)) advanced.jump(id, height);
        else physics?.jump(id, height);
      },
      update(seconds: number, input: InputSnapshot) {
        const follow = followers.get(data.activeCameraId);
        follow?.look(input.Look?.axis ?? [0, 0]);
        physics?.step(seconds);
        advanced?.step(seconds, input, follow?.yaw ?? 0);
        if (advanced && follow) follow.update(seconds, advanced.cameraDistance);
      },
      dispose,
    };
  } catch (error) {
    void Promise.allSettled(pending);
    dispose();
    throw error;
  }
}
