import { completeAnyWord, snippetCompletion, type Completion, type CompletionContext } from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';
import type { InputAction } from './input-config.ts';

export type ScriptLanguage = 'javascript' | 'cpp' | 'csharp';
export type PublicVariable = { name: string; type: string };
export type CompletionOptions = { language: ScriptLanguage; variables: PublicVariable[]; actions: InputAction[] };

const methods = [
  ['log', 'text'], ['isPressed', 'key'], ['isGrounded', ''], ['jump', 'height'],
  ['setMoveVelocity', 'x, z'], ['move', 'x, y, z'], ['loadScene', 'sceneId'], ['playSound', 'assetId'],
  ['setText', 'id, text'], ['addUi', 'id, kind, text, left, top, assetId'], ['setEnabled', 'id, enabled'],
  ['getPosition', 'id'], ['setPosition', 'id, x, y, z'], ['moveObject', 'id, x, y, z'],
  ['spawn', 'templateId, transform'], ['destroy', 'id'],
];
const cppMethods = methods.slice(0, 9).concat([
  ['position', 'axis'], ['number', 'name, fallback'], ['boolean', 'name, fallback'],
  ['vector', 'name, axis, fallback'], ['text', 'name, output, capacity'],
]);
const inputMethods = [['pressed', 'action'], ['justPressed', 'action'], ['justReleased', 'action'], ['axis', 'action']];
const combatMethods = [
  ['playAnimation', 'id, clip, loop, speed'], ['stopAnimation', 'id'], ['setRotation', 'id, x, y, z'],
  ['setObjectMoveVelocity', 'id, x, z'], ['setUiValue', 'id, value'],
  ['queryHitCount', ''], ['queryHitDistance', 'index'],
  ['saveData', 'key, value'], ['loadData', 'key'], ['deleteData', 'key'],
];
const scriptQueries = [['cameraMove', 'side, forward'], ['raycast', 'request, origin, direction, distance, filter'],
  ['overlapSphere', 'request, origin, radius, filter'], ['queryHitId', 'index'],
  ['queryHitPoint', 'index'], ['queryHitNormal', 'index'], ['saveStatus', ''], ['saveValue', '']];
const cppQueries = [['raycast', 'request, x, y, z, dx, dy, dz, distance, filter'],
  ['overlapSphere', 'request, x, y, z, radius, filter'], ['queryHitId', 'index, output, capacity'],
  ['queryHitPoint', 'index, axis'], ['queryHitNormal', 'index, axis'], ['saveStatus', 'output, capacity'], ['saveValue', 'output, capacity']];
const csharpMethods = methods.concat([
  ['number', 'name, fallback'], ['boolean', 'name, fallback'], ['vector', 'name'], ['text', 'name, fallback'],
  ['transform', 'position, rotation, scale'],
]);
const events = [
  ['onStart', '', '再生開始'], ['onUpdate', 'deltaTime', '固定更新'], ['onTriggerEnter', 'otherId', 'トリガーに入ったとき'],
  ['onAction', 'actionId', 'UI操作'], ['onSpawn', 'objectId', 'オブジェクト生成'], ['onDestroy', 'objectId', 'オブジェクト削除'],
  ['onAnimationEnd', 'clip', 'アニメーション終了'], ['onQueryResult', 'requestId', '当たり判定の検索結果'],
  ['onSaveResult', 'key', 'セーブデータの読み書き結果'],
];
const headers = 'algorithm array assert.h cctype cfloat cmath cstddef cstdint cstdio cstdlib cstring ctime fstream functional iostream limits map math.h memory numeric optional queue random set sstream stdarg.h stdbool.h stddef.h stdint.h stdio.h string string_view tuple unordered_map unordered_set utility vector'.split(' ');
const cppStd = 'array clamp cout deque find find_if function make_pair make_shared make_unique map max min move optional ostringstream pair queue set shared_ptr sort sqrt string string_view tuple unique_ptr unordered_map unordered_set vector'.split(' ');
const keywords = {
  javascript: 'const let function if else for of while return true false null Math Number String Array Set Map',
  cpp: 'auto bool const constexpr double float int void if else for while return true false nullptr std',
  csharp: 'var bool const double float int string void class public private static if else for foreach while return true false null Math MathF',
};
const identifier = /^[\p{L}_$][\p{L}\p{N}\p{M}_$]*$/u;
const word = /[\p{L}\p{N}\p{M}_$]*/u;
const pascal = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);
const option = (label: string, type: string, detail?: string): Completion => ({ label, type, detail });

function callOptions(entries: string[][], language: ScriptLanguage): Completion[] {
  return entries.map(([name, parameters]) => ({
    label: language === 'csharp' ? pascal(name) : name,
    type: 'function',
    detail: '(' + parameters + ')',
  }));
}

function eventOptions(language: ScriptLanguage, hasPrefix: boolean) {
  return events.map(([name, argument, detail]) => {
    const lifecycleName = language === 'csharp' ? pascal(name) : name;
    const prefix = hasPrefix ? '' : language === 'javascript' ? 'function ' : 'void ';
    const parameter = !argument || (language === 'cpp' && name !== 'onUpdate') ? ''
      : language === 'javascript' ? argument : (name === 'onUpdate' ? 'double ' : 'string ') + argument;
    return snippetCompletion(prefix + lifecycleName + '(' + parameter + ') {\n\t${}\n}', {
      label: lifecycleName, type: 'function', detail, boost: 10,
    });
  });
}

function tokenResult(context: CompletionContext, options: Completion[], position?: number) {
  const token = context.matchBefore(word);
  const from = position ?? token?.from ?? context.pos;
  const after = context.state.sliceDoc(context.pos, context.state.doc.lineAt(context.pos).to).match(/^([\p{L}\p{N}\p{M}_$]+)/u);
  return { from, to: context.pos + (after?.[0].length ?? 0), options };
}

export function scriptCompletions(context: CompletionContext, { language, variables, actions }: CompletionOptions) {
  if (context.view?.composing) return null;
  const line = context.state.doc.lineAt(context.pos);
  const before = context.state.sliceDoc(line.from, context.pos);
  let syntax = syntaxTree(context.state).resolveInner(context.pos, -1);
  for (let node: typeof syntax | null = syntax; node; node = node.parent) {
    if (/comment/i.test(node.name)) return null;
    if (/string|quoted/i.test(node.name)) syntax = node;
  }
  const include = language === 'cpp' && /^\s*#\s*include\s*([<"])([\w./-]*)$/.exec(before);
  if (include) {
    const [, delimiter, name] = include;
    const closing = delimiter === '<' ? '>' : '"';
    const suffix = context.state.sliceDoc(context.pos, line.to);
    const to = context.pos + (suffix.match(/^[\w./-]*/)?.[0].length ?? 0);
    const closed = context.state.sliceDoc(to, to + 1) === closing;
    return { from: context.pos - name.length, to,
      options: (delimiter === '<' ? headers : ['browser_engine.hpp']).map(label => ({
        ...option(label, 'namespace'), apply: label + (closed ? '' : closing),
      })) };
  }

  const argument = /\b(api\s*\.\s*input\s*\.\s*\w+|engine\s*::\s*input\s*::\s*\w+|Engine\s*\.\s*Input\s*\.\s*\w+|(?:engine\s*::|Engine\s*\.)\s*\w+)\s*\(\s*(["'])([^"'\\]*)$/.exec(before)
    ?? /\b(properties)\s*\[\s*(["'])([^"'\\]*)$/.exec(before);
  if (argument) {
    const [, call, quote, partial] = argument;
    if (language !== 'javascript' && quote !== '"') return null;
    const method = /\w+$/.exec(call)?.[0].toLowerCase();
    let options: Completion[] = [];
    if (/(?:\.\s*input\s*\.|::\s*input\s*::)/i.test(call) && inputMethods.some(([name]) => name.toLowerCase() === method)) {
      options = actions.filter(action => action.type === (method === 'axis' ? 'axis2' : 'button'))
        .map(action => option(action.name, 'constant', '入力アクション'));
    } else {
      const kinds = { number: 'number', boolean: 'boolean', text: 'string', vector: 'vector3' };
      const kind = kinds[method as keyof typeof kinds];
      if (kind || call === 'properties') {
        options = variables.filter(variable => !kind || variable.type === kind || (kind === 'string' && variable.type === 'node'))
          .map(variable => option(variable.name, 'property', '公開変数'));
      }
    }
    if (!options.length) return null;
    const suffix = context.state.sliceDoc(context.pos, line.to);
    const closing = (quote === '"' ? /^(?:[^"\\]|\\.)*"/ : /^(?:[^'\\]|\\.)*'/).exec(suffix)?.[0];
    const to = context.pos + (closing ? closing.length - 1 : 0);
    const escaped = (label: string) => {
      const text = JSON.stringify(label).slice(1, -1);
      return quote === "'" ? text.replaceAll("'", "\\'") : text;
    };
    return { from: context.pos - partial.length, to,
      options: options.map(item => ({ ...item, apply: escaped(item.label) + (closing ? '' : quote) })) };
  }

  if (/string|quoted|regexp/i.test(syntax.name)) return null;
  const member = /\b([\w$]+)\s*(\?\.|\.|::)\s*(?:([\w$]+)\s*(\.|::)\s*)?([\p{L}\p{N}\p{M}_$]*)$/u.exec(before);
  if (member) {
    const [, owner, separator, nested, , partial] = member;
    if (language === 'cpp' && owner === 'std' && separator === '::' && !nested) {
      return tokenResult(context, cppStd.map(label => option(label, 'class')), context.pos - partial.length);
    }
    if (language === 'javascript' && owner === 'properties' && !nested) {
      return tokenResult(context, variables.filter(variable => identifier.test(variable.name))
        .map(variable => option(variable.name, 'property', '公開変数')), context.pos - partial.length);
    }
    const namespace = { javascript: 'api', cpp: 'engine', csharp: 'Engine' }[language];
    if (owner !== namespace || (nested && nested !== (language === 'csharp' ? 'Input' : 'input'))) return null;
    if (nested) return tokenResult(context, callOptions(language === 'cpp'
      ? inputMethods.map(([name, parameters]) => [name, name === 'axis' ? 'action, axis' : parameters]) : inputMethods, language));
    const members = callOptions(language === 'cpp' ? cppMethods : language === 'csharp' ? csharpMethods : methods, language);
    members.push(...callOptions([...combatMethods, ...(language === 'cpp' ? cppQueries : scriptQueries)], language));
    members.push(option(language === 'csharp' ? 'Input' : 'input', 'namespace'));
    if (language !== 'cpp') members.push(...['objectId', 'position'].map(name =>
      option(language === 'csharp' ? pascal(name) : name, 'property')));
    return tokenResult(context, members);
  }
  const current = context.matchBefore(word);
  if (!context.explicit && !current?.text) return null;
  const prefix = current ? before.slice(0, current.from - line.from) : before;
  const hasPrefix = /^\s*(?:(?:public|private|static)\s+)*(?:function|void)\s+$/.test(prefix);
  const general = [
    ...keywords[language].split(' ').map(label => option(label, 'keyword')),
    ...({ javascript: ['api', 'properties'], cpp: ['engine'], csharp: ['Engine'] }[language].map(label => option(label, 'namespace'))),
  ];
  if (hasPrefix || !prefix.trim()) general.push(...eventOptions(language, hasPrefix));
  const words = completeAnyWord(context);
  const known = new Set(general.map(item => item.label));
  if (words && 'options' in words) {
    general.push(...words.options.filter(item => !known.has(item.label) && identifier.test(item.label)));
  }
  return tokenResult(context, general);
}
