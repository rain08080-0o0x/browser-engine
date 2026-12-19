import { Language, Parser, type Node } from 'web-tree-sitter';

const events = {
  OnStart: ['onStart', 0], OnUpdate: ['onUpdate', 1], OnTriggerEnter: ['onTriggerEnter', 1],
  OnAction: ['onAction', 1], OnSpawn: ['onSpawn', 1], OnDestroy: ['onDestroy', 1],
  OnAnimationEnd: ['onAnimationEnd', 1], OnQueryResult: ['onQueryResult', 1],
  OnSaveResult: ['onSaveResult', 1],
} as const;
const engineMethods = new Set([
  'Log', 'Jump', 'IsGrounded', 'SetMoveVelocity', 'Move', 'LoadScene', 'PlaySound', 'AddUi', 'SetEnabled',
  'SetText', 'Spawn', 'Destroy', 'GetPosition', 'SetPosition', 'MoveObject', 'IsPressed',
  'CameraMove', 'SetObjectMoveVelocity', 'SetRotation', 'PlayAnimation', 'StopAnimation', 'SetUiValue', 'Raycast', 'OverlapSphere',
  'QueryHitCount', 'QueryHitId', 'QueryHitDistance', 'QueryHitPoint', 'QueryHitNormal',
  'SaveData', 'LoadData', 'DeleteData', 'SaveStatus', 'SaveValue',
]);
const mathMethods = new Set([
  'Abs', 'Min', 'Max', 'Sqrt', 'Pow', 'Sin', 'Cos', 'Tan', 'Asin', 'Acos', 'Atan', 'Atan2', 'Log', 'Log10',
  'Exp', 'Ceiling', 'Floor', 'Sign', 'Truncate', 'Clamp', 'PI', 'E',
]);
const numericTypes = new Set(['int', 'uint', 'short', 'ushort', 'byte', 'sbyte', 'float', 'double']);
const supportedTypes = new Set([...numericTypes, 'bool', 'string', 'void', 'var']);
const structured = new Set([
  'block', 'expression_statement', 'empty_statement', 'return_statement', 'if_statement', 'else_clause',
  'while_statement', 'do_statement', 'for_statement', 'break_statement', 'continue_statement',
  'parenthesized_expression', 'conditional_expression', 'binary_expression', 'assignment_expression',
  'prefix_unary_expression', 'postfix_unary_expression', 'invocation_expression', 'argument_list',
  'element_access_expression', 'bracketed_argument_list',
]);
const tokens = new Set([
  '{', '}', '(', ')', '[', ']', ';', ',', '?', ':', 'if', 'else', 'while', 'do', 'for', 'return',
  'break', 'continue', '+', '-', '*', '/', '%', '++', '--', '=', '+=', '-=', '*=', '/=', '%=',
  '<', '<=', '>', '>=', '&&', '||', '!', '??', '??=', '&', '|', '^', '~', '<<', '>>',
  '&=', '|=', '^=', '<<=', '>>=',
]);

function fail(node: Node, message = `未対応のC#構文です（${node.type}）。`): never {
  const { row, column } = node.startPosition;
  throw new Error(`Script.cs:${row + 1}:${column + 1}: ${message}`);
}

function field(node: Node, name: string) {
  return node.childForFieldName(name) ?? fail(node);
}

function children(node: Node) {
  return node.namedChildren.filter(child => child.type !== 'comment');
}

function identifier(node: Node) {
  const name = node.text.replace(/^@/, '');
  if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(name)) fail(node, '未対応の識別子です。');
  return 'cs_' + name;
}

function checkType(node: Node): string {
  if (node.type === 'array_type' && /^\w+\s*\[\]$/.test(node.text)) {
    const element = checkType(field(node, 'type'));
    if (element !== 'void' && element !== 'var') return element + '[]';
  }
  if (supportedTypes.has(node.text)) return node.text;
  return fail(node, `型 ${node.text} はこのエディタのC#スクリプトで使用できません。`);
}

function decodeString(text: string) {
  const simple: Record<string, string> = {
    "'": "'", '"': '"', '\\': '\\', '0': '\0', a: '\x07', b: '\b', f: '\f', n: '\n',
    r: '\r', t: '\t', v: '\v', e: '\x1b',
  };
  return text.replace(/\\([0abefnrtv'"\\]|u[0-9a-f]{4}|U[0-9a-f]{8}|x[0-9a-f]{1,4})/gi,
    (_, code: string) => Object.hasOwn(simple, code) ? simple[code]
      : String.fromCodePoint(Number.parseInt(code.slice(1), 16)));
}

const prelude = `const cs_number=(key,fallback=0)=>typeof properties[key]==="number"?properties[key]:fallback;
const cs_text=(key,fallback="")=>typeof properties[key]==="string"?properties[key]:fallback;
const cs_boolean=(key,fallback=false)=>typeof properties[key]==="boolean"?properties[key]:fallback;
const cs_vector=key=>Array.isArray(properties[key])?[...properties[key]]:[0,0,0];
const cs_transform=(position,rotation=[0,0,0],scale=[1,1,1])=>({position,rotation,scale});
const cs_clamp=(value,min,max)=>Math.min(max,Math.max(min,value));`;

export function translateCSharp(root: Node) {
  function emitMember(node: Node): string {
    const owner = field(node, 'expression');
    const name = field(node, 'name');
    const lower = name.text[0].toLowerCase() + name.text.slice(1);
    if (owner.type === 'this') return identifier(name);
    if (owner.text === 'Engine') {
      if (engineMethods.has(name.text)) return 'api.' + lower;
      if (['ObjectId', 'Position'].includes(name.text)) return 'api.' + lower;
      if (['Number', 'Text', 'Boolean', 'Vector', 'Transform'].includes(name.text)) return 'cs_' + lower;
    }
    if (owner.type === 'member_access_expression' && field(owner, 'expression').text === 'Engine' &&
        field(owner, 'name').text === 'Input' && ['Axis', 'Pressed', 'JustPressed', 'JustReleased'].includes(name.text)) {
      return 'api.input.' + lower;
    }
    if (['Math', 'MathF'].includes(owner.text) && mathMethods.has(name.text)) {
      if (name.text === 'Clamp') return 'cs_clamp';
      if (name.text === 'Ceiling') return 'Math.ceil';
      return 'Math.' + (['PI', 'E'].includes(name.text) ? name.text : name.text.toLowerCase());
    }
    if (name.text === 'Length') return emit(owner) + '.length';
    return fail(name, `メンバー ${node.text} は使用できません。`);
  }

  function emitVariables(node: Node, fieldDeclaration = false): string {
    const type = checkType(field(node, 'type'));
    const defaults = numericTypes.has(type) ? '0' : type === 'bool' ? 'false' : 'null';
    const declarations = children(node).slice(1).map(item => {
      if (item.type !== 'variable_declarator') fail(item);
      const parts = children(item);
      if (parts.length > 2) fail(item);
      if (!parts[1] && !fieldDeclaration) fail(item, '変数に初期値を設定してください。');
      return `${identifier(field(item, 'name'))} = ${parts[1] ? emit(parts[1]) : defaults}`;
    });
    const constant = node.parent?.children.some(child => child.text === 'const');
    return (constant ? 'const ' : 'let ') + declarations.join(', ');
  }

  function emitParameters(node: Node): string[] {
    return children(node).map(parameter => {
      if (parameter.type !== 'parameter' || children(parameter).length !== 2) fail(parameter);
      checkType(field(parameter, 'type'));
      return identifier(field(parameter, 'name'));
    });
  }

  function emitArray(node: Node) {
    const initializer = children(node).find(child => child.type === 'initializer_expression');
    if (!initializer) fail(node, '配列の初期値を { } で指定してください。');
    if (node.type === 'array_creation_expression') checkType(field(node, 'type'));
    return '[' + children(initializer).map(emit).join(', ') + ']';
  }

  function emitInterpolation(node: Node) {
    const verbatim = children(node)[0]?.text.includes('@');
    const parts = children(node).slice(1).map(item => {
      if (item.type === 'interpolation') {
        const expression = children(item).filter(child => child.type !== 'interpolation_brace');
        if (expression.length !== 1) fail(item, '補間文字列の書式指定は使用できません。');
        return 'String(' + emit(expression[0]) + ')';
      }
      if (item.type !== 'string_content' && item.type !== 'escape_sequence') fail(item);
      const text = item.text.replaceAll('{{', '{').replaceAll('}}', '}');
      return JSON.stringify(verbatim ? text.replaceAll('""', '"') : decodeString(text));
    });
    return '("" ' + parts.map(part => '+ ' + part + ' ').join('') + ')';
  }

  const definedEvents = new Map<string, string>();
  const memberNames = new Set<string>();
  function emitMethod(node: Node, topLevel = false): string {
    const name = field(node, 'name');
    const signature = field(node, 'parameters');
    const parameters = emitParameters(signature);
    const type = checkType(field(node, node.type === 'method_declaration' ? 'returns' : 'type'));
    const allowedModifiers = new Set(['public', 'private', 'protected', 'internal', 'static']);
    const modifier = children(node).find(part => part.type === 'modifier' && !allowedModifiers.has(part.text));
    if (modifier || children(node).some(part => ['attribute_list', 'type_parameter_list', 'type_parameter_constraints_clause'].includes(part.type))) {
      fail(modifier ?? node, 'このメソッド宣言は使用できません。');
    }
    if (topLevel) {
      if (memberNames.has(name.text)) fail(name, 'メソッドのオーバーロードは使用できません。');
      memberNames.add(name.text);
      if (Object.hasOwn(events, name.text)) {
        const [event, count] = events[name.text as keyof typeof events];
        if (type !== 'void' || parameters.length !== count) fail(node, `${name.text} は戻り値 void、引数 ${count} 個で定義してください。`);
        if (count) {
          const argumentType = checkType(field(children(signature)[0], 'type'));
          if (event === 'onUpdate' ? !['float', 'double'].includes(argumentType) : argumentType !== 'string') {
            fail(signature, event === 'onUpdate' ? 'OnUpdateの引数にはfloatかdoubleを指定してください。' : '引数にはstringを指定してください。');
          }
        }
        definedEvents.set(event, identifier(name));
      }
    }
    const body = field(node, 'body');
    return `function ${identifier(name)}(${parameters.join(', ')}) ${body.type === 'arrow_expression_clause'
      ? `{ return ${emit(children(body)[0])}; }` : emit(body)}`;
  }

  function emit(node: Node): string {
    if (!node.isNamed) {
      if (node.type === '==' || node.type === '!=') return node.text + '=';
      if (tokens.has(node.type)) return node.text;
      return fail(node);
    }
    if (structured.has(node.type)) return node.children.map(emit).join(' ');
    switch (node.type) {
      case 'comment': return '';
      case 'identifier': return identifier(node);
      case 'boolean_literal':
      case 'null_literal': return node.text;
      case 'integer_literal':
      case 'real_literal': {
        const hexOrBinary = /^0[xb]/i.test(node.text);
        const value = Number(node.text.replaceAll('_', '').replace(hexOrBinary ? /[uUlL]+$/ : /[uUlLfFdDmM]+$/, ''));
        if (!Number.isFinite(value) || (node.type === 'integer_literal' && !Number.isSafeInteger(value))) fail(node, '対応範囲外の数値です。');
        return String(value);
      }
      case 'string_literal':
      case 'character_literal': return JSON.stringify(decodeString(node.text.slice(1, -1)));
      case 'verbatim_string_literal': return JSON.stringify(node.text.slice(2, -1).replaceAll('""', '"'));
      case 'interpolated_string_expression': return emitInterpolation(node);
      case 'member_access_expression': return emitMember(node);
      case 'argument': {
        if (node.childCount !== 1) fail(node, '名前付き引数やref/outは使用できません。');
        return emit(children(node)[0]);
      }
      case 'local_declaration_statement': return emitVariables(children(node)[0]) + ';';
      case 'variable_declaration': return emitVariables(node);
      case 'local_function_statement': return emitMethod(node);
      case 'initializer_expression': return '[' + children(node).map(emit).join(', ') + ']';
      case 'array_creation_expression':
      case 'implicit_array_creation_expression': return emitArray(node);
      case 'foreach_statement':
        checkType(field(node, 'type'));
        return `for (const ${identifier(field(node, 'left'))} of ${emit(field(node, 'right'))}) ${emit(field(node, 'body'))}`;
      case 'cast_expression': {
        const type = checkType(field(node, 'type'));
        const value = emit(field(node, 'value'));
        if (!numericTypes.has(type)) fail(node, '数値型同士のキャストを使用してください。');
        if (type === 'double') return '(' + value + ')';
        if (type === 'float') return 'Math.fround(' + value + ')';
        return 'Math.trunc(' + value + ')';
      }
      default: return fail(node);
    }
  }

  if (root.hasError) {
    let problem = root;
    while (!problem.isError && !problem.isMissing) {
      const child = problem.children.find(item => item.hasError || item.isMissing);
      if (!child) break;
      problem = child;
    }
    fail(problem, 'C#の構文を確認してください。');
  }
  const declarations = children(root).filter(node => {
    if (node.type !== 'using_directive') return true;
    if (!/^using\s+System\s*;$/.test(node.text)) fail(node, 'エンジン内蔵のAPIと using System; を使用できます。');
    return false;
  });
  const scriptClass = declarations.find(node => node.type === 'class_declaration');
  let members: Node[];
  if (scriptClass) {
    if (declarations.length !== 1 || children(scriptClass).some(node => !['identifier', 'modifier', 'declaration_list'].includes(node.type))) {
      fail(scriptClass, '継承を使わず、1つのクラスにスクリプトを書いてください。');
    }
    members = children(field(scriptClass, 'body'));
  } else {
    members = declarations.map(node => node.type === 'global_statement' ? children(node)[0] : node);
  }
  const script = members.map(node => {
    if (node.type === 'method_declaration' || node.type === 'local_function_statement') return emitMethod(node, true);
    if (node.type === 'field_declaration' || node.type === 'local_declaration_statement') {
      if (children(node).some(child => child.type !== 'variable_declaration' &&
          !(child.type === 'modifier' && ['static', 'readonly', 'const', 'public', 'private', 'internal'].includes(child.text)))) fail(node);
      return emitVariables(children(node).find(child => child.type === 'variable_declaration') ?? fail(node), true) + ';';
    }
    return fail(node, 'フィールドとメソッドを定義してください。');
  });
  if (!definedEvents.size) fail(root, 'OnStart() や OnUpdate(double deltaTime) などのイベントを定義してください。');
  const entries = Array.from(definedEvents, ([name, method]) => `${name}: ${name === 'onDestroy' ? `id => ${method}(id ?? api.objectId)` : method}`).join(', ');
  return `const { ${[...definedEvents.keys()].join(', ')} } = (() => {\n${prelude}\n${script.join('\n')}\nreturn { ${entries} };\n})();`;
}

export async function createCSharpCompiler(grammar: string | Uint8Array, runtimeUrl?: string) {
  await Parser.init(runtimeUrl ? { locateFile: () => runtimeUrl } : undefined);
  const language = await Language.load(grammar);
  return (source: string) => {
    const parser = new Parser();
    try {
      parser.setLanguage(language);
      const tree = parser.parse(source);
      if (!tree) throw new Error('C#の解析を完了できませんでした。');
      try { return translateCSharp(tree.rootNode); } finally { tree.delete(); }
    } finally { parser.delete(); }
  };
}
