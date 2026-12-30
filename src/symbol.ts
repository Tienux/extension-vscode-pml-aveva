// Symbol table of a PML file: which members, gadgets, methods and variables exist, and where.
// This file does NOT depend on VS Code: it takes text and returns plain data.

import { stripCode, toStatements, Problem } from './analyzer';

export interface Variable {
  name: string;   // as written, with its prefix: '!x' or '!!x'
  type?: string;  // declared or inferred type, when known
  line: number;   // line of the declaration or of the first assignment (starting at 0)
  col: number;    // column of the name on that line
}

export interface Member {
  name: string;                // without the dot: 'catalog'
  kind: 'member' | 'gadget';
  type?: string;               // declared type, or the gadget kind ('button', 'frame'...)
  line: number;
}

export interface Callable {    // a method or a function
  name: string;                // method: 'init' (no dot), function: '!!calc'
  params: Variable[];
  returnType?: string;
  startLine: number;
  endLine: number;
  locals: Variable[];          // the parameters first, then the variables assigned inside
}

export interface FileSymbols {
  kind: 'object' | 'form' | 'function' | 'unknown';
  name?: string;               // object name or form name
  members: Member[];           // declared members and form gadgets
  methods: Callable[];
  functions: Callable[];
  globals: Variable[];         // !!variables assigned somewhere in the file
  topLevel: Variable[];        // variables assigned outside any method or function (macros)
}

const GADGETS = new Set([
  'frame', 'para', 'paragraph', 'button', 'toggle', 'rtoggle', 'rgroup', 'option', 'combobox',
  'list', 'text', 'textpane', 'view', 'slider', 'line', 'container', 'selector',
]);

// Type of a variable, guessed from the right-hand side of its first assignment
function inferType(rhs: string): string | undefined {
  if (/^['|]/.test(rhs)) return 'STRING';
  if (/^[-+]?\d/.test(rhs)) return 'REAL';
  if (/^(true|false)\b/i.test(rhs)) return 'BOOLEAN';
  const obj = /^object\s+([A-Za-z_]\w*)\s*\(/i.exec(rhs);
  if (obj) return obj[1];
  const ctor = /^(array|string|real|boolean)\s*\(/i.exec(rhs);
  if (ctor) return ctor[1].toUpperCase();
  return undefined;
}

// "!a is string, !b" -> two variables
function parseParams(list: string | undefined, line: number, lineText: string): Variable[] {
  const out: Variable[] = [];
  if (!list) return out;
  let from = lineText.indexOf('(');
  for (const part of list.split(',')) {
    const p = /^\s*(!\w+)(?:\s+is\s+(\w+))?\s*$/i.exec(part);
    if (!p) continue;
    const col = lineText.indexOf(p[1], Math.max(from, 0));
    from = col + 1;
    out.push({ name: p[1], type: p[2], line, col });
  }
  return out;
}

export function buildSymbols(text: string): FileSymbols {
  const original = text.split(/\r?\n/);
  const stripped = stripCode(text);
  const symbols: FileSymbols = { kind: 'unknown', members: [], methods: [], functions: [], globals: [], topLevel: [] };

  let current: Callable | null = null; // the method or function being read
  let inObject = false;                // between "define object" and "endobject"
  let formDepth = 0;                   // > 0 inside "setup form" ... "exit" (frames count as one level each)

  // Add a variable, or complete the type of a variable we already know
  const addVariable = (list: Variable[], v: Variable) => {
    const known = list.find(x => x.name.toLowerCase() === v.name.toLowerCase());
    if (!known) list.push(v);
    else if (!known.type && v.type) known.type = v.type;
  };
  const closeCurrent = (endLine: number) => {
    if (current) { current.endLine = Math.max(endLine, current.startLine); current = null; }
  };

  for (const st of toStatements(stripped)) {
    const t = st.text;
    const lineText = stripped[st.line];
    let m: RegExpExecArray | null;

    // --- containers: object, form ------------------------------------------
    if ((m = /^define\s+object\s+(\w+)/i.exec(t))) {
      closeCurrent(st.line - 1);
      symbols.kind = 'object'; symbols.name = m[1];
      inObject = true; formDepth = 0;
      continue;
    }
    if (/^endobject\b/i.test(t)) { inObject = false; continue; }
    if ((m = /^(?:setup|layout)\s+form\s+(!!\w+)/i.exec(t))) {
      closeCurrent(st.line - 1);
      symbols.kind = 'form'; symbols.name = m[1];
      formDepth = 1; inObject = false;
      continue;
    }

    // --- methods and functions ----------------------------------------------
    if ((m = /^define\s+method\s+\.(\w+)\s*(?:\((.*)\))?\s*(?:is\s+(\w+))?/i.exec(t))) {
      closeCurrent(st.line - 1);
      inObject = false; formDepth = 0;
      const params = parseParams(m[2], st.line, lineText);
      current = { name: m[1], params, returnType: m[3], startLine: st.line, endLine: st.line, locals: [...params] };
      symbols.methods.push(current);
      continue;
    }
    if ((m = /^define\s+function\s+(!!\w+)\s*(?:\((.*)\))?\s*(?:is\s+(\w+))?/i.exec(t))) {
      closeCurrent(st.line - 1);
      inObject = false; formDepth = 0;
      if (symbols.kind === 'unknown') symbols.kind = 'function';
      const params = parseParams(m[2], st.line, lineText);
      current = { name: m[1], params, returnType: m[3], startLine: st.line, endLine: st.line, locals: [...params] };
      symbols.functions.push(current);
      continue;
    }
    if (/^(endmethod|endfunction)\b/i.test(t)) { closeCurrent(st.line); continue; }

    // --- inside a form: gadgets, and the "exit" that closes frames and the form ---
    if (formDepth > 0) {
      if (/^exit\b/i.test(t)) { formDepth--; continue; }
      const g = /^(\w+)\s+\.(\w+)/.exec(t);
      if (g && GADGETS.has(g[1].toLowerCase())) {
        const kind = g[1].toLowerCase() === 'para' ? 'paragraph' : g[1].toLowerCase();
        symbols.members.push({ name: g[2], kind: 'gadget', type: kind, line: st.line });
        if (kind === 'frame') formDepth++;
        continue;
      }
    }

    // --- members --------------------------------------------------------------
    if ((inObject || formDepth > 0) && (m = /^member\s+\.(\w+)(?:\s+is\s+(\w+))?/i.exec(t))) {
      symbols.members.push({ name: m[1], kind: 'member', type: m[2], line: st.line });
      continue;
    }

    // --- variables ----------------------------------------------------------------
    const target = current ? current.locals : symbols.topLevel;

    // do !i from ... / do !item values ... / do !i index ...
    if ((m = /^do\s+(!\w+)\s+(from|values|index|indices)\b/i.exec(t))) {
      const type = m[2].toLowerCase() === 'values' ? undefined : 'REAL';
      addVariable(target, { name: m[1], type, line: st.line, col: lineText.indexOf(m[1]) });
      continue;
    }

    // PML 1: var !x ...   var !!x ...
    if ((m = /^(\s*var\s+)(!{1,2}[A-Za-z_]\w*)/i.exec(lineText))) {
      const name = m[2];
      addVariable(name.startsWith('!!') ? symbols.globals : target, { name, line: st.line, col: m[1].length });
      continue;
    }

    // !x = ...   !x[1] = ...   !!x = ...      (but not !this.x = ..., which is a member)
    if ((m = /^(\s*)(!{1,2}[A-Za-z_]\w*)\s*((?:\[(?:[^\[\]]|\[[^\]]*\])*\]\s*)*)=(?!=)/.exec(lineText))) {
      const name = m[2];
      const rhs = original[st.line].slice(m[0].length).trim();
      const type = m[3].length > 0 ? 'ARRAY' : inferType(rhs);
      const variable = { name, type, line: st.line, col: m[1].length };
      addVariable(name.startsWith('!!') ? symbols.globals : target, variable);
    }
  }

  closeCurrent(original.length - 1); // a method that is never closed lasts until the end of the file
  return symbols;
}

// The method or function that contains this line, if any
export function scopeAt(symbols: FileSymbols, line: number): Callable | undefined {
  return [...symbols.methods, ...symbols.functions].find(c => line >= c.startLine && line <= c.endLine);
}

// Members that E3D gives to every form
const FORM_MEMBERS = [
  'formtitle', 'icontitle', 'formrevision', 'initcall', 'autocall', 'okcall', 'cancelcall', 'quitcall',
  'killingcall', 'firstshowncall', 'keyboardfocus', 'popup', 'bar', 'form', 'name',
];

// Globals that E3D provides
const E3D_GLOBALS = ['!!ce', '!!error'];

// Variables and members: used without being defined (error or warning), or never read (warning)
export function checkVariables(text: string): Problem[] {
  const symbols = buildSymbols(text);
  const code = stripCode(text);
  const statements = toStatements(code);
  const hasThis = symbols.kind === 'object' || symbols.kind === 'form';
  const problems: Problem[] = [];
  const report = (line: number, col: number, name: string, message: string, more: Partial<Problem> = {}) =>
    problems.push({ line, startCol: col, endCol: col + name.length, message, ...more });

  // Declared members: "member .x", gadgets and menus "button .x", and menus made by newMenu('x')
  const members = new Set(symbols.kind === 'form' ? FORM_MEMBERS : []);
  for (const st of statements) {
    const d = /^[a-z]+\s+\.(\w+)/i.exec(st.text);
    if (d) members.add(d[1].toLowerCase());
  }
  for (const m of text.matchAll(/\.newMenu\s*\(\s*['|](\w+)/gi)) members.add(m[1].toLowerCase());

  const globals = new Set([...E3D_GLOBALS, ...symbols.globals.map(g => g.name.toLowerCase())]);
  if (symbols.name) globals.add(symbols.name.toLowerCase());

  for (const st of statements) {
    if (/^define\b/i.test(st.text)) continue; // a signature declares its parameters

    // In a message ($p) or a macro call ($m), only "$!x" refers to a variable
    const usage = /^\$[pm]\b/i.test(st.text) ? /(?<=\$)![A-Za-z_]\w*/g : /(?<![\w.!])![A-Za-z_]\w*/g;
    // These commands take the name of a form, which is defined in its own file
    const formCommand = /^(show|hide|kill|pml|setup|layout|loadform|q|query)\b/i.test(st.text);

    for (let line = st.line; line <= st.endLine; line++) {
      // !this.x  (not "!this.x(": a method call can be a built-in one)
      if (hasThis) {
        for (const match of code[line].matchAll(/(?<![\w.!])!this\.(\w+)\b(?!\s*\()/gi)) {
          if (members.has(match[1].toLowerCase())) continue;
          report(line, match.index!, match[0], `'.${match[1]}' is not a declared member of this ${symbols.kind}`);
        }
      }

     if (!formCommand) {
        for (const match of code[line].matchAll(/(?<![\w.!])!![A-Za-z_]\w*\b(?!\s*[.(])/g)) {
          if (globals.has(match[0].toLowerCase())) continue;
          report(line, match.index!, match[0], `'${match[0]}' is not defined`);
        }
      }

      // !x
      for (const match of code[line].matchAll(usage)) {
        const name = match[0];
        const col = match.index!;
        const lower = name.toLowerCase();
        const scope = scopeAt(symbols, line);
        const known = (scope ? scope.locals : symbols.topLevel).find(v => v.name.toLowerCase() === lower);

        if (lower === '!this') {
          if (!hasThis) report(line, col, name, `'${name}' only exists in objects and forms`);
        } else if (known && (known.line < st.line || (known.line === line && known.col === col))) {
          continue; // defined earlier, or this is the definition itself
        } else if (!known || known.line <= st.endLine) {
          report(line, col, name, `'${name}' is not defined`);
        } else {
          report(line, col, name, `'${name}' is used before it is defined (line ${known.line + 1})`);
        }
      }
    }
  }

  // Local variables that are assigned but never read.
  // Strings are kept: PML reads variables inside them ('$!x', BLOCK('!x.name')).
  const readable = stripCode(text, true);
  const scopes = [...symbols.methods, ...symbols.functions];
  for (const scope of [undefined, ...scopes]) {
    for (const v of scope ? scope.locals : symbols.topLevel) {
      if (scope?.params.includes(v)) continue;
      if (/^\s*do\s/i.test(code[v.line])) continue; // a loop counter does not have to be read

      const escaped = v.name.slice(1);
      const uses = new RegExp(`(?<![\\w!])!${escaped}(?!\\w)`, 'gi');
      // "!x = ...", "!x[1] = ..." and "var !x ..." write the variable
      const write = new RegExp(`^\\s*(var\\s+!${escaped}(?!\\w)|!${escaped}\\s*(\\[.*\\]\\s*)?=(?!=))`, 'i');
      const isRead = readable.some((l, line) =>
        scopeAt(symbols, line) === scope && (l.replace(write, '').match(uses) !== null));
      if (!isRead) report(v.line, v.col, v.name, `'${v.name}' is declared but its value is never read`, { warning: true, unused: true });
    }
  }

  return problems;
}