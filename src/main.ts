import './style.css';
import demo from './demo.json';
import { movableNode, parseProject } from './project';
import { createRuntime } from './runtime';

function element<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}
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
  let playing = player;
  const play = element<HTMLButtonElement>('play');
  const form = element<HTMLFormElement>('coordinates');
  const inputs = ['x', 'y', 'z'].map(name => form.elements.namedItem(name) as HTMLInputElement);

  function apply(next: typeof project, nextPlaying: boolean) {
    runtime.load(next, nextPlaying);
    project = next;
    playing = nextPlaying;
    movableNode(project).transform.position.forEach((value, index) => {
      inputs[index].value = String(value);
    });
    for (const field of Array.from(form.elements)) {
      (field as HTMLInputElement | HTMLButtonElement).disabled = playing;
    }
    element<HTMLInputElement>('open').disabled = playing;
    play.textContent = playing ? '停止' : '再生';
    status.textContent = playing ? 'WASD または矢印キーで箱を操作' : project.name;
    if (playing) canvas.focus();
  }

  apply(project, player);
  if (player) {
    canvas.addEventListener('pointerdown', () => canvas.focus());
    return;
  }
  element('controls').hidden = false;
  form.addEventListener('submit', event => {
    event.preventDefault();
    const next = structuredClone(project);
    const [x, y, z] = inputs.map(input => input.valueAsNumber);
    movableNode(next).transform.position = [x, y, z];
    apply(parseProject(next), false);
  });
  play.onclick = () => apply(project, !playing);
  element('save').onclick = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.download = 'game.json';
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const open = element<HTMLInputElement>('open');
  open.onchange = async () => {
    const file = open.files?.[0];
    open.value = '';
    if (!file) return;
    open.disabled = true;
    play.disabled = true;
    try {
      if (file.size > 1024 * 1024) throw new Error('試作の上限は1 MiBです。');
      apply(parseProject(JSON.parse(await file.text())), false);
    } catch (error) {
      status.textContent = `読み込み失敗 — ${error instanceof Error ? error.message : String(error)}`;
    } finally {
      open.disabled = false;
      play.disabled = false;
    }
  };
}

start().catch(error => {
  status.textContent = `起動できません — ${error instanceof Error ? error.message : String(error)}`;
});
