// Symbol table of a PML file: which members, gadgets, methods and variables exist, and where.
// This file does NOT depend on VS Code: it takes text and returns plain data.

import { stripCode, toStatements } from './analyzer';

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
    if ((m = /^do\s+(!\w+)\s+(from|values|index)\b/i.exec(t))) {
      const type = m[2].toLowerCase() === 'values' ? undefined : 'REAL';
      addVariable(target, { name: m[1], type, line: st.line, col: lineText.indexOf(m[1]) });
      continue;
    }

    // !x = ...   !x[1] = ...   !!x = ...      (but not !this.x = ..., which is a member)
    if ((m = /^(\s*)(!{1,2}[A-Za-z_]\w*)\s*((?:\[[^\]]*\]\s*)*)=(?!=)/.exec(lineText))) {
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