import type { Asset, AssetFiles, GameAction, SceneData } from './project';

export function createGameUi(
  overlay: HTMLElement, data: SceneData, assets: Asset[], files: AssetFiles,
  dispatch?: (actions: readonly GameAction[]) => void, onAction?: (id: string) => void,
) {
  const urls = new Map<string, string>();
  const sounds = new Map<HTMLAudioElement, string | undefined>();
  const audioNodes = new Set(data.nodes.filter(node => node.components.some(component => component.type === 'audio'))
    .map(node => node.id));
  const widgets = new Map<string, HTMLElement>();
  const labels = new Map<HTMLElement, string>();
  const fragment = document.createDocumentFragment();
  function assetUrl(id: string) {
    const existing = urls.get(id);
    if (existing) return existing;
    const asset = assets.find(item => item.id === id);
    if (!asset || !files[asset.sha256]) return;
    const url = URL.createObjectURL(new Blob([files[asset.sha256]], { type: asset.mime }));
    urls.set(id, url);
    return url;
  }
  function play(id: string, volume = 1, loop = false, owner?: string) {
    const url = assetUrl(id);
    if (!url || (paused && !loop)) return;
    if (sounds.size >= 32) return;
    const audio = new Audio(url);
    audio.volume = volume;
    audio.loop = loop;
    audio.onended = () => { sounds.delete(audio); };
    sounds.set(audio, owner);
    if (!paused) void audio.play().catch(() => { sounds.delete(audio); });
  }
  type Widget = { id: string; kind: 'text' | 'button' | 'image' | 'meter'; text: string;
    left: number; top: number; assetId?: string; value?: number };
  let score = 0;
  let mounted = false;
  let paused = false;
  function addWidget(component: Widget, actions: readonly GameAction[] = []) {
    const old = widgets.get(component.id);
    if (old) {
      labels.delete(old);
      old.remove();
    }
    const tag = { text: 'div', button: 'button', image: 'img', meter: 'meter' } as const;
    const widget = document.createElement(tag[component.kind]);
    widgets.set(component.id, widget);
    widget.className = 'game-widget';
    widget.style.left = component.left + '%';
    widget.style.top = component.top + '%';
    if (widget instanceof HTMLMeterElement) {
      widget.setAttribute('aria-label', component.text);
      widget.value = component.value ?? 1;
    } else if (widget instanceof HTMLImageElement) {
      widget.alt = component.text;
      const url = assetUrl(component.assetId!);
      if (url) widget.src = url;
    } else {
      labels.set(widget, component.text);
      widget.textContent = component.text.replaceAll('{score}', String(score));
      if (widget instanceof HTMLButtonElement) {
        if (dispatch) widget.onclick = () => { if (paused) return; onAction?.(component.id); dispatch(actions); };
        else widget.tabIndex = -1;
      }
    }
    (mounted ? overlay : fragment).append(widget);
  }
  for (const node of data.nodes) {
    const component = node.components.find(entry => entry.type === 'ui');
    if (component) addWidget({ ...component, id: node.id }, component.actions);
  }
  return {
    mount(score: number) {
      overlay.replaceChildren(fragment);
      mounted = true;
      overlay.hidden = false;
      this.renderScore(score);
    },
    startAudio() {
      for (const node of data.nodes) {
        const audio = node.components.find(entry => entry.type === 'audio');
        if (audio && audioNodes.has(node.id)) play(audio.assetId, audio.volume, audio.loop, node.id);
      }
    },
    renderScore(value: number) {
      score = value;
      for (const [element, label] of labels) element.textContent = label.replaceAll('{score}', String(score));
    },
    addWidget(component: Widget) {
      if (widgets.has(component.id) || widgets.size < 500) addWidget(component);
    },
    setText(id: string, text: string) {
      const widget = widgets.get(id);
      if (widget && labels.has(widget)) {
        labels.set(widget, text);
        widget.textContent = text;
      }
    },
    setValue(id: string, value: number) {
      const widget = widgets.get(id);
      if (widget instanceof HTMLMeterElement) widget.value = value;
    },
    removeNode(id: string) {
      audioNodes.delete(id);
      const widget = widgets.get(id);
      if (widget) {
        labels.delete(widget);
        widgets.delete(id);
        widget.remove();
      }
      for (const [sound, owner] of sounds) {
        if (owner !== id) continue;
        sound.pause();
        sound.removeAttribute('src');
        sound.load();
        sounds.delete(sound);
      }
    },
    play,
    setPaused(value: boolean) {
      if (paused === value) return;
      paused = value;
      for (const sound of sounds.keys()) {
        if (paused) sound.pause();
        else void sound.play().catch(() => {});
      }
    },
    dispose() {
      for (const sound of sounds.keys()) { sound.pause(); sound.removeAttribute('src'); sound.load(); }
      sounds.clear();
      for (const url of urls.values()) URL.revokeObjectURL(url);
      overlay.replaceChildren();
      overlay.hidden = true;
    },
  };
}
