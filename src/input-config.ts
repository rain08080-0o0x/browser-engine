import { z } from 'zod';

const key = z.string().min(1).max(48);
const deviceButton = z.number().int().min(0).max(31);
const deviceAxis = z.number().int().min(0).max(15);
const buttonBinding = z.discriminatedUnion('device', [
  z.object({ device: z.literal('key'), code: key }).strict(),
  z.object({ device: z.literal('pad'), index: deviceButton }).strict(),
  z.object({ device: z.literal('touch'), control: z.enum(['jump', 'dash', 'attack']) }).strict(),
]);
const axisBinding = z.discriminatedUnion('device', [
  z.object({ device: z.literal('keys'), left: key, right: key, down: key, up: key }).strict(),
  z.object({ device: z.literal('stick'), x: deviceAxis, y: deviceAxis, invertY: z.boolean().optional() }).strict(),
  z.object({ device: z.literal('touchStick') }).strict(),
  z.object({ device: z.literal('drag'), pointer: z.enum(['mouse', 'touch']), sensitivity: z.number().positive().max(1).optional() }).strict(),
]);
const name = z.string().trim().min(1).max(40);
export const inputAction = z.discriminatedUnion('type', [
  z.object({ name, type: z.literal('button'), bindings: z.array(buttonBinding).max(16) }).strict(),
  z.object({ name, type: z.literal('axis2'), bindings: z.array(axisBinding).max(16) }).strict(),
]);
export type InputAction = z.infer<typeof inputAction>;
export type InputState = { pressed: boolean; justPressed: boolean; justReleased: boolean; axis: [number, number] };
export type InputSnapshot = Record<string, InputState>;
export const builtInTypes = { Move: 'axis2', Look: 'axis2', Jump: 'button', Dash: 'button' } as const;
export const inputActions = z.array(inputAction).min(4).max(32).superRefine((actions, context) => {
  const map = new Map(actions.map(action => [action.name, action.type]));
  if (map.size !== actions.length) context.addIssue({ code: 'custom', message: 'アクション名が重複しています。' });
  for (const [action, type] of Object.entries(builtInTypes)) {
    if (map.get(action) !== type) context.addIssue({ code: 'custom', message: action + ' の種類または定義を確認してください。' });
  }
});

export const defaultInput: InputAction[] = [
  { name: 'Move', type: 'axis2', bindings: [
    { device: 'keys', left: 'KeyA', right: 'KeyD', down: 'KeyS', up: 'KeyW' },
    { device: 'keys', left: 'ArrowLeft', right: 'ArrowRight', down: 'ArrowDown', up: 'ArrowUp' },
    { device: 'touchStick' }, { device: 'stick', x: 0, y: 1, invertY: true },
  ] },
  { name: 'Look', type: 'axis2', bindings: [
    { device: 'drag', pointer: 'mouse' }, { device: 'drag', pointer: 'touch' },
    { device: 'stick', x: 2, y: 3 },
  ] },
  { name: 'Jump', type: 'button', bindings: [{ device: 'key', code: 'Space' }, { device: 'touch', control: 'jump' }, { device: 'pad', index: 0 }] },
  { name: 'Dash', type: 'button', bindings: [{ device: 'key', code: 'ShiftLeft' }, { device: 'key', code: 'ShiftRight' },
    { device: 'touch', control: 'dash' }, { device: 'pad', index: 1 }] },
];
