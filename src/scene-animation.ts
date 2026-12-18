import type { AnimationGroup } from '@babylonjs/core/Animations/animationGroup';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';

export type AnimationRequest = { clip: string; loop: boolean; speed: number };

export function createSceneAnimations(onEnd: (id: string, clip: string) => void) {
  const models = new Map<string, { node: TransformNode; groups: AnimationGroup[];
    active?: { group: AnimationGroup; request: AnimationRequest; observer: ReturnType<AnimationGroup['onAnimationGroupEndObservable']['add']> } }>();

  function stop(id: string) {
    const model = models.get(id);
    const active = model?.active;
    if (!model || !active) return;
    model.active = undefined;
    active.group.onAnimationGroupEndObservable.remove(active.observer);
    active.group.stop(true);
  }

  function play(id: string, request: AnimationRequest) {
    const model = models.get(id);
    const group = model?.groups.find(candidate => candidate.name === request.clip);
    if (!model || !group) return false;
    const active = model.active;
    if (active?.group === group && group.isStarted &&
        active.request.loop === request.loop && active.request.speed === request.speed) return true;
    stop(id);
    const observer = group.onAnimationGroupEndObservable.add(() => {
      if (model.active?.group !== group) return;
      group.onAnimationGroupEndObservable.remove(observer);
      model.active = undefined;
      if (model.node.isEnabled()) onEnd(id, group.name);
    });
    model.active = { group, request, observer };
    group.start(request.loop, request.speed);
    return true;
  }

  return {
    add(id: string, node: TransformNode, groups: AnimationGroup[]) { models.set(id, { node, groups }); },
    remove(id: string) { stop(id); models.delete(id); },
    play, stop,
    step(group: AnimationGroup, seconds: number) {
      const animation = group.targetedAnimations[0]?.animation;
      const active = group.animatables[0];
      if (!animation || !active) return;
      const span = group.to - group.from;
      const next = active.masterFrame + seconds * animation.framePerSecond * group.speedRatio;
      group.goToFrame(group.loopAnimation && span > 0 && next > group.to
        ? group.from + (next - group.from) % span : Math.min(group.to, next));
      if (!group.loopAnimation && next >= group.to) group.stop();
    },
  };
}
