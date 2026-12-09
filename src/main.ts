import './style.css';
import demo from './demo.json';
import { parseProject } from './project';
import { createRuntime } from './runtime';
import { element, startEditor } from './editor';

const status = element('status');
const canvas = element<HTMLCanvasElement>('viewport');
const player = new URLSearchParams(location.search).get('mode') === 'player';

async function start() {
  let project = parseProject(demo);
  if (player) {
    const response = await fetch(new URL('game.json', location.href));
    if (!response.ok) throw new Error('ゲームデータが見つかりません。');
    project = parseProject(await response.json());
  }
  const runtime = createRuntime(canvas);
  window.addEventListener('pagehide', event => {
    if (!event.persisted) runtime.dispose();
  });
  if (player) {
    runtime.load(project, true);
    status.textContent = 'WASD または矢印キーで箱を操作';
    canvas.focus();
    canvas.addEventListener('pointerdown', () => canvas.focus());
  } else {
    startEditor(canvas, runtime, project);
  }
}

start().catch(error => {
  status.textContent = `起動できません — ${error instanceof Error ? error.message : String(error)}`;
});
