import { createColliderPreview, type ColliderPreviewMode } from './collider-preview';
import { createCameraFrustum } from './camera-frustum';
import '@babylonjs/core/Culling/ray';
import { GizmoManager } from '@babylonjs/core/Gizmos/gizmoManager';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { SceneNode, Transform } from './project';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { attachNavigation } from './editor-navigation';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Space } from '@babylonjs/core/Maths/math.axis';
import { PointerEventTypes } from '@babylonjs/core/Events/pointerEvents';
import type { createRuntime } from './runtime';

type LoadedScene = ReturnType<ReturnType<typeof createRuntime>['load']>;

const touchViewport = window.matchMedia('(pointer: coarse), (max-width: 820px)');

type Mode = 'hand' | 'position' | 'rotation' | 'scale';

export function createEditorView(
  canvas: HTMLCanvasElement, select: (id: string) => void,
  commit: (id: string, transform: Transform) => void,
) {
  let camera: ArcRotateCamera | undefined;
  let scene: LoadedScene | undefined;
  let gizmos: GizmoManager | undefined;
  let mode: Mode = 'position';
  let dragging = false;
  let touchRotation: AbortController | undefined;
  let frustum: ReturnType<typeof createCameraFrustum> | undefined;
  let frustumVisible = true;
  let colliderPreview: ReturnType<typeof createColliderPreview> | undefined;
  let colliderPreviewMode: ColliderPreviewMode = 'off';
  let navigation: ReturnType<typeof attachNavigation> | undefined;
  let selected: string | undefined;
  function configure() {
    if (!gizmos) return;
    navigation?.setHand(mode === 'hand');
    gizmos.positionGizmoEnabled = mode === 'position';
    gizmos.rotationGizmoEnabled = mode === 'rotation';
    gizmos.scaleGizmoEnabled = mode === 'scale';
    gizmos.scaleRatio = touchViewport.matches ? 1.65 : 1;
    gizmos.attachToNode(selected ? scene?.nodes.get(selected) ?? null : null);
  }
  return {
    get dragging() { return dragging; },
    setFrustumVisible(value: boolean) {
      frustumVisible = value;
      frustum?.setVisible(value);
    },
    setColliderPreviewMode(value: ColliderPreviewMode) {
      colliderPreviewMode = value;
      colliderPreview?.setMode(value);
    },
    get navigating() { return navigation?.active ?? false; },
    focusSelection() {
      const node = selected && scene?.nodes.get(selected);
      if (!camera || !node || dragging || navigation?.active) return;
      node.computeWorldMatrix(true);
      const meshes = node.getChildMeshes().filter(mesh => mesh.getTotalVertices() > 0);
      const bounds = meshes.length ? node.getHierarchyBoundingVectors(true) : undefined;
      camera.target.copyFrom(bounds ? bounds.min.add(bounds.max).scale(0.5) : node.getAbsolutePosition());
      const radius = bounds ? Vector3.Distance(bounds.min, bounds.max) / 2 : 1;
      const vertical = camera.fov / 2;
      const horizontal = Math.atan(Math.tan(vertical) * canvas.clientWidth / Math.max(1, canvas.clientHeight));
      camera.radius = Math.max(0.25, Math.min(500, radius * 1.15 / Math.sin(Math.max(0.01, Math.min(vertical, horizontal)))));
    },
    setMode(next: Mode) { mode = next; configure(); },
    detach() {
      dragging = false;
      touchRotation?.abort();
      gizmos?.dispose();
      gizmos = undefined;
      frustum?.dispose();
      frustum = undefined;
      colliderPreview?.dispose();
      colliderPreview = undefined;
      navigation?.dispose();
      navigation = undefined;
    },
    attach(loaded: LoadedScene, sources: SceneNode[]) {
      const saved = camera && { alpha: camera.alpha, beta: camera.beta, radius: camera.radius, target: camera.target.clone() };
      scene = loaded;
      camera = new ArcRotateCamera('editor-camera', saved?.alpha ?? -Math.PI / 2,
        saved?.beta ?? Math.PI / 3, saved?.radius ?? 13, saved?.target ?? Vector3.Zero(), loaded.scene);
      camera.lowerRadiusLimit = 0.1;
      camera.upperRadiusLimit = 500;
      navigation = attachNavigation(canvas, camera, () => dragging);
      loaded.scene.activeCamera = camera;
      frustum = createCameraFrustum(loaded.scene);
      frustum.setVisible(frustumVisible);
      colliderPreview = createColliderPreview(loaded.scene, loaded.nodes, sources);
      if (selected) colliderPreview.select(selected);
      colliderPreview.setMode(colliderPreviewMode);
      gizmos = new GizmoManager(loaded.scene, touchViewport.matches ? 2 : 1);
      gizmos.usePointerToAttachGizmos = false;
      function finishDrag() {
        if (!dragging) return;
        dragging = false;
        const id = selected;
        const node = id && loaded.nodes.get(id);
        if (!id || !node) return;
        const rotation = node.rotationQuaternion?.toEulerAngles() ?? node.rotation;
        commit(id, {
          position: node.position.asArray(),
          rotation: rotation.scale(180 / Math.PI).asArray(),
          scale: node.scaling.asArray(),
        });
      }
      for (const kind of ['position', 'rotation', 'scale'] as const) {
        gizmos.positionGizmoEnabled = kind === 'position';
        gizmos.rotationGizmoEnabled = kind === 'rotation';
        gizmos.scaleGizmoEnabled = kind === 'scale';
        const gizmo = gizmos.gizmos[kind === 'position' ? 'positionGizmo' :
          kind === 'rotation' ? 'rotationGizmo' : 'scaleGizmo']!;
        gizmo.onDragStartObservable.add(() => { dragging = true; });
        gizmo.onDragEndObservable.add(finishDrag);
      }
      configure();
      touchRotation = new AbortController();
      const touchOptions = { capture: true, signal: touchRotation.signal };
      const editorCamera = camera;
      let ring: {
        pointer: number; axis: Vector3; centerX: number; centerY: number; facing: number;
        x: number; y: number; node: TransformNode;
        originalEuler: Vector3; originalQuaternion: Quaternion | null;
      } | undefined;
      canvas.addEventListener('pointerdown', event => {
        if (event.pointerType !== 'touch' || mode !== 'rotation' || dragging || !gizmos || !selected) return;
        const gizmo = gizmos.gizmos.rotationGizmo;
        const node = loaded.nodes.get(selected);
        if (!gizmo || !node) return;
        const viewport = canvas.getBoundingClientRect();
        const pick = gizmos.utilityLayer.utilityLayerScene.pick(event.clientX - viewport.left, event.clientY - viewport.top);
        if (!pick.hit || !pick.pickedMesh) return;
        const mesh = pick.pickedMesh;
        const axisIndex = [gizmo.xGizmo, gizmo.yGizmo, gizmo.zGizmo].findIndex(handle =>
          mesh.isDescendantOf(handle.dragBehavior.attachedNode));
        if (axisIndex < 0) return;
        const axis = [Vector3.Right(), Vector3.Up(), Vector3.Forward()][axisIndex];
        const engine = loaded.scene.getEngine();
        const width = engine.getRenderWidth();
        const height = engine.getRenderHeight();
        node.computeWorldMatrix(true);
        const pivot = node.getAbsolutePosition();
        const projected = Vector3.Project(pivot, Matrix.Identity(), editorCamera.getTransformationMatrix(),
          editorCamera.viewport.toGlobal(width, height));
        const axisWorld = Vector3.TransformNormal(axis, node.getWorldMatrix()).normalize();
        const facing = Vector3.Dot(axisWorld, editorCamera.position.subtract(pivot).normalize());
        ring = {
          pointer: event.pointerId, node, axis, facing,
          centerX: viewport.left + projected.x * viewport.width / width,
          centerY: viewport.top + projected.y * viewport.height / height,
          x: event.clientX, y: event.clientY,
          originalEuler: node.rotation.clone(), originalQuaternion: node.rotationQuaternion?.clone() ?? null,
        };
        dragging = true;
        canvas.setPointerCapture(event.pointerId);
        event.preventDefault();
        event.stopImmediatePropagation();
      }, touchOptions);
      canvas.addEventListener('pointermove', event => {
        if (ring?.pointer !== event.pointerId) return;
        const dx = event.clientX - ring.x;
        const dy = event.clientY - ring.y;
        const oldAngle = Math.atan2(ring.y - ring.centerY, ring.x - ring.centerX);
        const angle = Math.atan2(event.clientY - ring.centerY, event.clientX - ring.centerX);
        const delta = Math.atan2(Math.sin(angle - oldAngle), Math.cos(angle - oldAngle));
        const amount = Math.abs(ring.facing) > 0.15 ? -Math.sign(ring.facing) * delta : (dx - dy) * 0.012;
        ring.node.rotate(ring.axis, amount, Space.LOCAL);
        ring.x = event.clientX;
        ring.y = event.clientY;
        event.stopImmediatePropagation();
      }, touchOptions);
      for (const eventType of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
        canvas.addEventListener(eventType, event => {
          if (ring?.pointer !== event.pointerId) return;
          const completed = ring;
          ring = undefined;
          if (eventType === 'pointerup') finishDrag();
          else {
            dragging = false;
            completed.node.rotation.copyFrom(completed.originalEuler);
            completed.node.rotationQuaternion = completed.originalQuaternion;
          }
          event.stopImmediatePropagation();
        }, touchOptions);
      }
      loaded.scene.onPointerObservable.add(info => {
        const id = info.pickInfo?.pickedMesh?.metadata?.nodeId;
        if (!dragging && !navigation?.active && info.event.button === 0 && typeof id === 'string') select(id);
      }, PointerEventTypes.POINTERPICK);
    },
    highlight(id: string) {
      selected = id;
      frustum?.select(scene?.cameras.get(id));
      colliderPreview?.select(id);
      configure();
      for (const mesh of scene?.scene.meshes ?? []) {
        mesh.showBoundingBox = mesh.metadata?.nodeId === selected;
      }
    },
  };
}
