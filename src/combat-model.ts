import { strToU8 } from 'fflate';
import type { Vector3Value } from './project';

type Animation = {
  name: string;
  samplers: { input: number; output: number; interpolation: 'LINEAR' }[];
  channels: { sampler: number; target: { node: number; path: 'rotation' | 'translation' } }[];
};

export function makeCombatModel(color: Vector3Value) {
  const parts: Uint8Array[] = [];
  const views: { buffer: number; byteOffset: number; byteLength: number }[] = [];
  const accessors: { bufferView: number; componentType: number; count: number; type: string; min?: number[]; max?: number[] }[] = [];
  let bytes = 0;
  function accessor(values: Float32Array<ArrayBuffer> | Uint16Array<ArrayBuffer>, type: string, width: number,
    min?: number[], max?: number[]) {
    const byteLength = values.byteLength;
    const padded = new Uint8Array((byteLength + 3) & ~3);
    padded.set(new Uint8Array(values.buffer, values.byteOffset, byteLength));
    const bufferView = views.push({ buffer: 0, byteOffset: bytes, byteLength }) - 1;
    parts.push(padded);
    bytes += padded.length;
    return accessors.push({ bufferView, componentType: values instanceof Float32Array ? 5126 : 5123,
      count: values.length / width, type, min, max }) - 1;
  }

  const points = [[-1,-1,-1], [1,-1,-1], [1,1,-1], [-1,1,-1], [-1,-1,1], [1,-1,1], [1,1,1], [-1,1,1]];
  const faces = [[0,3,2,1], [4,5,6,7], [0,4,7,3], [1,2,6,5], [0,1,5,4], [3,7,6,2]];
  const normals = [[0,0,-1], [0,0,1], [-1,0,0], [1,0,0], [0,-1,0], [0,1,0]];
  const position = accessor(new Float32Array(faces.flatMap(face => face.flatMap(index => points[index].map(value => value / 2)))),
    'VEC3', 3, [-0.5,-0.5,-0.5], [0.5,0.5,0.5]);
  const normal = accessor(new Float32Array(normals.flatMap(vector => [...vector, ...vector, ...vector, ...vector])), 'VEC3', 3);
  const indices = accessor(new Uint16Array(faces.flatMap((_, index) => [0,1,2,0,2,3].map(value => value + index * 4))), 'SCALAR', 1);

  const mesh = (material: number) => ({ primitives: [{ attributes: { POSITION: position, NORMAL: normal }, indices, material }] });
  const block = (translation: Vector3Value, scale: Vector3Value, material = 0) => ({ mesh: material, translation, scale });
  const nodes = [
    { name: 'Fighter', children: [1, 2, 3, 4, 5, 6, 7] },
    block([0, 0.04, 0], [0.64, 0.65, 0.42]),
    block([0, 0.58, 0], [0.50, 0.42, 0.42]),
    block([0, 0.58, 0.222], [0.36, 0.10, 0.032], 1),
    block([-0.17, -0.59, 0], [0.24, 0.58, 0.28]),
    block([0.17, -0.59, 0], [0.24, 0.58, 0.28]),
    block([-0.45, 0.03, 0], [0.22, 0.59, 0.26]),
    { translation: [0.43, 0.17, 0], children: [8, 9] },
    block([0, -0.21, 0], [0.22, 0.60, 0.25]),
    block([0.04, -0.49, 0.27], [0.10, 0.10, 0.78], 1),
  ];
  function clip(name: string, times: number[], tracks: { node: number; axis: 'x' | 'z'; degrees: number[] }[],
    vertical = times.map(() => 0)): Animation {
    const input = accessor(new Float32Array(times), 'SCALAR', 1, [times[0]], [times.at(-1)!]);
    const rotations = [0, 4, 5, 6, 7].map(node => tracks.find(track => track.node === node)
      ?? { node, axis: 'x' as const, degrees: times.map(() => 0) });
    const samplers = rotations.map(({ axis, degrees }) => {
      const values = degrees.flatMap(degree => {
        const radians = degree * Math.PI / 360;
        const sin = Math.sin(radians);
        return [axis === 'x' ? sin : 0, 0, axis === 'z' ? sin : 0, Math.cos(radians)];
      });
      return { input, output: accessor(new Float32Array(values), 'VEC4', 4), interpolation: 'LINEAR' as const };
    });
    const channels: Animation['channels'] = rotations.map(({ node }, sampler) => ({ sampler, target: { node, path: 'rotation' } }));
    channels.push({ sampler: samplers.length, target: { node: 0, path: 'translation' } });
    samplers.push({ input, output: accessor(new Float32Array(vertical.flatMap(y => [0, y, 0])), 'VEC3', 3), interpolation: 'LINEAR' });
    return { name, samplers, channels };
  }
  const animations = [
    clip('Idle', [0, 0.5, 1], [{ node: 7, axis: 'x', degrees: [0, 8, 0] }, { node: 0, axis: 'z', degrees: [0, 1, 0] }]),
    clip('Run', [0, 0.2, 0.4], [
      { node: 4, axis: 'x', degrees: [27, -27, 27] }, { node: 5, axis: 'x', degrees: [-27, 27, -27] },
      { node: 6, axis: 'x', degrees: [-25, 25, -25] }, { node: 7, axis: 'x', degrees: [22, -22, 22] },
    ]),
    clip('Attack', [0, 0.11, 0.29], [{ node: 7, axis: 'x', degrees: [0, -108, 55] }]),
    clip('Hit', [0, 0.10, 0.24], [{ node: 0, axis: 'z', degrees: [0, -11, 0] }]),
    clip('Defeat', [0, 0.34], [{ node: 0, axis: 'x', degrees: [0, 87] }], [0, -0.69]),
  ];
  const material = (rgb: Vector3Value, metallicFactor: number) => ({
    pbrMetallicRoughness: { baseColorFactor: [...rgb, 1], metallicFactor, roughnessFactor: 0.7 },
  });
  const json = strToU8(JSON.stringify({ asset: { version: '2.0', generator: 'Browser Engine combat sample' }, scene: 0,
    scenes: [{ nodes: [0] }], nodes, animations, meshes: [mesh(0), mesh(1)],
    materials: [material(color, 0.1), material([0.80, 0.86, 0.92], 0.55)],
    buffers: [{ byteLength: bytes }], bufferViews: views, accessors }));
  const jsonSize = (json.length + 3) & ~3;
  const out = new Uint8Array(28 + jsonSize + bytes);
  const header = new DataView(out.buffer);
  for (const [offset, value] of [[0, 0x46546c67], [4, 2], [8, out.length], [12, jsonSize], [16, 0x4e4f534a],
    [20 + jsonSize, bytes], [24 + jsonSize, 0x004e4942]]) header.setUint32(offset, value, true);
  out.fill(32, 20, 20 + jsonSize);
  out.set(json, 20);
  let offset = 28 + jsonSize;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}
