import type { Asset, AssetFiles, GameAction, SceneData } from './project';

export function createGameUi(
  overlay: HTMLElement, data: SceneData, assets: Asset[], files: AssetFiles,
  dispatch?: (actions: readonly GameAction[]) => void, onAction?: (id: string) => void,
) {
  const urls = new Map<string, string>();
  const sounds = new Set<HTMLAudioElement>();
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
  function play(id: string, volume = 1, loop = false) {
    const url = assetUrl(id);
    if (!url) return;
    if (sounds.size >= 32) return;
    const audio = new Audio(url);
    audio.volume = volume;
    audio.loop = loop;
    audio.onended = () => { sounds.delete(audio); };
    sounds.add(audio);
    void audio.play().catch(() => { sounds.delete(audio); });
  }
  for (const node of data.nodes) {
    const component = node.components.find(entry => entry.type === 'ui');
    if (!component) continue;
    const widget = document.createElement(component.kind === 'text' ? 'div' : component.kind === 'button' ? 'button' : 'img');
    widgets.set(node.id, widget);
    widget.className = 'game-widget';
    widget.style.left = component.left + '%';
    widget.style.top = component.top + '%';
    if (widget instanceof HTMLImageElement) {
      widget.alt = component.text;
      const url = assetUrl(component.assetId!);
      if (url) widget.src = url;
    } else {
      labels.set(widget, component.text);
      if (widget instanceof HTMLButtonElement) {
        if (dispatch) widget.onclick = () => { onAction?.(node.id); dispatch(component.actions ?? []); };
        else widget.tabIndex = -1;
      }
    }
    fragment.append(widget);
  }
  return {
    mount(score: number) {
      overlay.replaceChildren(fragment);
      overlay.hidden = false;
      this.renderScore(score);
    },
    startAudio() {
      for (const node of data.nodes) {
        const audio = node.components.find(entry => entry.type === 'audio');
        if (audio) play(audio.assetId, audio.volume, audio.loop);
      }
    },
    renderScore(score: number) {
      for (const [element, label] of labels) element.textContent = label.replaceAll('{score}', String(score));
    },
    setText(id: string, text: string) {
      const widget = widgets.get(id);
      if (widget && labels.has(widget)) {
        labels.set(widget, text);
        widget.textContent = text;
      }
    },
    play,
    setPaused(paused: boolean) {
      for (const sound of sounds) {
        if (paused) sound.pause();
        else void sound.play().catch(() => {});
      }
    },
    dispose() {
      for (const sound of sounds) { sound.pause(); sound.removeAttribute('src'); sound.load(); }
      sounds.clear();
      for (const url of urls.values()) URL.revokeObjectURL(url);
      overlay.replaceChildren();
      overlay.hidden = true;
    },
  };
}
