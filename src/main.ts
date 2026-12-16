import { restoreWorkspace } from './storage';
import './style.css';
import demo from './demo.json';
import { parseProject, runtimeProject, type AssetFiles } from './project';
import { createRuntime } from './runtime';
import { touchGameplay } from './touch-controls';

const status = document.getElementById('status')!;
const canvas = document.querySelector<HTMLCanvasElement>('#viewport')!;
const player = new URLSearchParams(location.search).get('mode') === 'player';

async function start() {
  if (player && touchGameplay) document.body.classList.add('touch-player');
  let project = parseProject(demo);
  const files: AssetFiles = Object.create(null);
  if (player) {
    const response = await fetch(new URL('game.json', location.href));
    if (!response.ok) throw new Error('ゲームデータが見つかりません。');
    project = runtimeProject(parseProject(await response.json()));
    await Promise.all(project.assets.map(async asset => {
      const assetResponse = await fetch(new URL('assets/' + asset.sha256, location.href));
      if (!assetResponse.ok) throw new Error(`素材がありません: ${asset.name}`);
      files[asset.sha256] = new Uint8Array(await assetResponse.arrayBuffer());
    }));
  }
  const runtime = createRuntime(canvas);
  if (player) {
    await runtime.load(project, true, files).ready;
    status.textContent = touchGameplay ? '' : 'WASD または矢印キーで箱を操作';
    canvas.focus({ preventScroll: true });
    canvas.addEventListener('pointerdown', () => canvas.focus({ preventScroll: true }));
  } else {
    const { startEditor } = await import('./editor');
    let saved;
    try { saved = await restoreWorkspace(); }
    catch { document.getElementById('save-status')!.textContent = '自動保存を読み込めませんでした。'; }
    startEditor(canvas, runtime, saved?.project ?? project, saved?.files ?? {});
  }
  window.addEventListener('pagehide', event => {
    if (!event.persisted) runtime.dispose();
  });
}

start().catch(error => {
  status.textContent = `起動できません — ${error instanceof Error ? error.message : String(error)}`;
});
