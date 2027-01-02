// Go to definition, references and highlights, inside one file.
// This file does NOT depend on VS Code: it takes text and returns plain data.

import { stripCode } from './analyzer';
import { buildSymbols, scopeAt } from './symbol';

export interface Location {
  line: number;     // line number, starting at 0
  startCol: number;
  endCol: number;
}

interface Occurrence extends Location {
  key: string;          // occurrences with the same key are the same symbol
  declaration: boolean; // \"member .x\", \"define method .x\"...
}

// Every name of the file that can be navigated
function findOccurrences(text: string): Occurrence[] {
  const symbols = buildSymbols(text);
  // Strings are kept because of callbacks (|!this.init()|) and substitutions ('$!x')
  const code = stripCode(text, true);
  const formName = symbols.name?.toLowerCase();
  const out: Occurrence[] = [];
  const add = (line: number, startCol: number, name: string, key: string, declaration = false) =>
    out.push({ line, startCol, endCol: startCol + name.length, key: key.toLowerCase(), declaration });

  // Methods first: \"!this.x\" without parentheses can also name a method (callbacks)
  const methods = new Set(symbols.methods.map(m => m.name.toLowerCase()));
  const members = new Set<string>();

  // --- declarations ----------------------------------------------------------
  code.forEach((l, line) => {
    let m: RegExpExecArray | null;
    if ((m = /^(\s*define\s+method\s+\.)(\w+)/i.exec(l))) {
      add(line, m[1].length, m[2], `method:${m[2]}`, true);
    } else if ((m = /^(\s*define\s+function\s+)(!!\w+)/i.exec(l))) {
      add(line, m[1].length, m[2], `global:${m[2]}`, true);
    } else if ((m = /^(\s*setup\s+form\s+)(!!\w+)/i.exec(l))) {
      add(line, m[1].length, m[2], `global:${m[2]}`, true);
    } else if (!scopeAt(symbols, line) && (m = /^(\s*[a-z]+\s+\.)(\w+)/i.exec(l))) {
      // member, gadget or menu
      members.add(m[2].toLowerCase());
      add(line, m[1].length, m[2], `member:${m[2]}`, true);
    }
  });

  // --- uses ------------------------------------------------------------------
  code.forEach((l, line) => {
    const declared = (col: number) => out.some(o => o.declaration && o.line === line && o.startCol === col);

    // !this.x, or !!thisForm.x
    for (const m of l.matchAll(/(?<![\w.!])(!this|!!\w+)\.(\w+)(\s*\()?/gi)) {
      const owner = m[1].toLowerCase();
      if (owner !== '!this' && owner !== formName) continue;
      const name = m[2].toLowerCase();
      // a gadget and a method often share a name: the parentheses tell them apart
      const isMethod = methods.has(name) && (m[3] !== undefined || !members.has(name));
      add(line, m.index! + m[1].length + 1, m[2], `${isMethod ? 'method' : 'member'}:${name}`);
    }

    // !x and !!x
    for (const m of l.matchAll(/(?<![\w.!])!{1,2}[A-Za-z_]\w*/g)) {
      if (declared(m.index!)) continue;
      const scope = scopeAt(symbols, line);
      const key = m[0].startsWith('!!') ? `global:${m[0]}` : `local:${scope?.startLine ?? 'top'}:${m[0]}`;
      add(line, m.index!, m[0], key);
    }
  });

  // --- definition of the variables: parameter or first assignment -------------
  for (const o of out) {
    if (o.declaration) continue;
    const [kind] = o.key.split(':');
    const name = o.key.slice(o.key.lastIndexOf(':') + 1);
    let variable;
    if (kind === 'local') {
      const scope = scopeAt(symbols, o.line);
      variable = (scope ? scope.locals : symbols.topLevel).find(v => v.name.toLowerCase() === name);
    } else if (kind === 'global' && !out.some(d => d.declaration && d.key === o.key)) {
      variable = symbols.globals.find(v => v.name.toLowerCase() === name);
    }
    if (variable && variable.line === o.line && variable.col === o.startCol) o.declaration = true;
  }

  return out;
}

// The symbol under the cursor: where it is defined and everywhere it appears in its scope
export function symbolAt(text: string, line: number, col: number):
  { definition?: Location; references: Location[] } | undefined {
  const all = findOccurrences(text);
  const current = all.find(o => o.line === line && col >= o.startCol && col <= o.endCol);
  if (!current) return undefined;

  const same = all.filter(o => o.key === current.key).sort((a, b) => a.line - b.line || a.startCol - b.startCol);
  return { definition: same.find(o => o.declaration), references: same };
}