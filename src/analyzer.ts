// Structure analysis of a PML file: which blocks are opened and closed.
// This file does NOT depend on VS Code: it takes text and returns a list of problems.

export interface Edit {
  line: number;     // line number, starting at 0
  startCol: number; // the text between startCol and endCol is replaced (equal columns = insertion)
  endCol: number;
  text: string;     // '\n' starts a new line
}

export interface Fix {
  title: string;    // label shown in the Quick Fix menu
  edits: Edit[];
}


export interface Problem {
  line: number;      // line number, starting at 0
  startCol: number;  // column where the underline starts
  endCol: number;    // column where the underline ends
  message: string; // description
  fixes?: Fix[];    // optional fixes to offer in the Quick Fix menu, the preferred one first
  warning?: boolean; // warning instead of error
  unused?: boolean;  // VS Code fades unused code
}

export interface Statement { line: number; endLine: number; startCol: number; endCol: number; text: string; }


type Kind = 'object' | 'method' | 'function' | 'form' | 'frame' | 'if' | 'do' | 'handle';

// For each kind of block: how it opens and how it closes (used in messages)
const INFO: Record<Kind, { open: string; close: string }> = {
  object:   { open: 'define object',   close: 'endobject' },
  method:   { open: 'define method',   close: 'endmethod' },
  function: { open: 'define function', close: 'endfunction' },
  form:     { open: 'setup form',      close: 'exit' },
  frame:    { open: 'frame',           close: 'exit' },
  if:       { open: 'if … then',       close: 'endif' },
  do:       { open: 'do',              close: 'enddo' },
  handle:   { open: 'handle',          close: 'endhandle' },
};

// Which closing keyword can close which kind of block
const CLOSERS: Record<string, Kind[]> = {
  endobject: ['object'],
  endmethod: ['method'],
  endfunction: ['function'],
  exit: ['form', 'frame'],
  endif: ['if'],
  enddo: ['do'],
  endhandle: ['handle'],
};

// These blocks cannot be nested in another one: a new 'define' means everything still open is abandoned
const TOP_LEVEL: Kind[] = ['object', 'method', 'function', 'form'];

interface Entry {
  kind: Kind; line: number; startCol: number; endCol: number;
  // Set on an 'if' that is already reported as incomplete: it still matches its 'endif',
  // and if it has none, the 'endif' is added to its fix instead of reporting a second error.
  incomplete?: Fix;
}

// "(…)" alone, or followed by and/or: a condition with no command after it
function isBareCondition(rest: string): boolean {
  if (!rest.startsWith('(')) return false;
  let depth = 0;
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '(') depth++;
    else if (rest[i] === ')' && --depth === 0) return /^\s*((and|or)\b.*)?$/i.test(rest.slice(i + 1));
  }
  return true; // parenthesis never closed
}
// ---------------------------------------------------------------------------
// Step 1: blank out comments and strings (replaced by spaces,
// so that the columns stay correct).
// This function is used to ignore comments and strings when analyzing the structure of the code.
// ---------------------------------------------------------------------------
export function stripCode(text: string, keepStrings = false): string[] {
  const lines = text.split(/\r?\n/);
  const out: string[] = [];
  let inBlock = false; // inside a $( ... $) comment

  for (const line of lines) {
    // Check if it's relevant to remove $P (message) and $M (macro) lines
    // if (!inBlock && /^\s*\$[pm]\b/i.test(line)) { // $P (message) and $M (macro) lines are not code
    //   out.push(' '.repeat(line.length));
    //   continue;
    // }
    let res = '';
    let i = 0;
    while (i < line.length) {
      if (inBlock) {
        const end = line.indexOf('$)', i);
        if (end === -1) { res += ' '.repeat(line.length - i); i = line.length; }
        else { res += ' '.repeat(end + 2 - i); i = end + 2; inBlock = false; }
        continue;
      }
      const c = line[i];
      const next = line[i + 1];
      if (c === '$' && next === '(') { inBlock = true; res += '  '; i += 2; continue; }
      if (c === '$' && next === '*') { res += ' '.repeat(line.length - i); i = line.length; continue; }
      if (c === '-' && next === '-' && (i === 0 || /\s/.test(line[i - 1]))) {
        res += ' '.repeat(line.length - i); i = line.length; continue;
      }
      if (c === "'" || c === '|') { // string: up to the same delimiter, or the end of the line
        const end = line.indexOf(c, i + 1);
        const stop = end === -1 ? line.length : end + 1;
        res += keepStrings ? line.slice(i, stop) : ' '.repeat(stop - i);
        i = stop;
        continue;
      }
      res += c;
      i++;
    }
    out.push(res);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Step 2: join continued lines (a '$' at the end of a line means the statement continues on the next one)
// ---------------------------------------------------------------------------
export let toStatements = (code: string[]): Statement[] => {
  const out: Statement[] = [];
  let i = 0;
  while (i < code.length) {
    const first = code[i];
    if (first.trim() === '') { i++; continue; }
    const startCol = first.length - first.trimStart().length;
    const endCol = first.trimEnd().length;
    let text = first.trim();
    let j = i;
    while (text.endsWith('$') && j + 1 < code.length) {
      j++;
      text = (text.slice(0, -1) + ' ' + code[j].trim()).trim();
    }
    out.push({ line: i, endLine: j, startCol, endCol, text });
    i = j + 1;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Step 3: follow the blocks with a stack
// ---------------------------------------------------------------------------
export function analyze(text: string): Problem[] {
  const problems: Problem[] = []; //resulting problems found in the code
  const stack: Entry[] = []; // stack of opened blocks

    const sourceLines = text.split(/\r?\n/);
    const indentOf = (line: number) => /^[ \t]*/.exec(sourceLines[line])?.[0] ?? '';

    // afterLine: the missing keyword belongs right after this line, i.e. after the last
    // statement that was read before the problem was detected.
    const unclosed = (e: Entry, before: string, afterLine: number) => {
      const { open, close } = INFO[e.kind];
      const insert = { line: afterLine, startCol: sourceLines[afterLine].length, endCol: sourceLines[afterLine].length, text: '\n' + indentOf(e.line) + close };
      if (e.incomplete) { e.incomplete.edits.push(insert); return; }
      // Only the innermost open block gets a fix: once it is fixed, the next one becomes the innermost.
      const isInnermost = e === [...stack].reverse().find(x => !x.incomplete);
      problems.push({
        line: e.line, startCol: e.startCol, endCol: e.endCol,
        message: `'${open}' is never closed: '${close}' is missing ${before}`,
        fixes: isInnermost ? [{ title: `Insert '${close}'`, edits: [insert] }] : undefined,
      });
    };
  // Helper function to find the last index of a kind in the stack
  const lastIndexOfKind = (kinds: Kind[]) => {
    for (let k = stack.length - 1; k >= 0; k--) if (kinds.includes(stack[k].kind)) return k;
    return -1;
  };
   let lastEnd = -1;
  const code = stripCode(text);
  for (const st of toStatements(code)) {
    const prevEndLine = lastEnd;
    lastEnd = st.endLine;
    const endOfCode = code[st.endLine].trimEnd().length; // where the statement ends, before any comment

    // --- 'then' without 'if' ----------------------------------------------
    // (a statement starting with '$' can be a message, its words are not code)
    if (/(^|[\s)])then$/i.test(st.text) && !/^(\$|(else)?if\b)/i.test(st.text)) {
      const startCol = endOfCode - 'then'.length;
      const remove: Fix = { title: "Remove 'then'", edits: [{ line: st.endLine, startCol, endCol: endOfCode, text: '' }] };
      const fixes = [remove];
      if (st.text.startsWith('(')) {
        const addIf: Fix = { title: "Add 'if'", edits: [{ line: st.line, startCol: st.startCol, endCol: st.startCol, text: 'if ' }] };
        fixes.unshift(addIf);
        stack.push({ kind: 'if', line: st.line, startCol: st.startCol, endCol: st.endCol, incomplete: addIf });
      }
      problems.push({ line: st.endLine, startCol, endCol: endOfCode, message: "'then' without a matching 'if'", fixes });
      continue;
    }
    const m = /^([a-z]+)\b\s*(.*)$/i.exec(st.text);
    if (!m) continue;
    const word = m[1].toLowerCase();
    const rest = m[2];
    const wordEnd = st.startCol + word.length;
    const where = `(line ${st.line + 1})`;

    // --- openers ---------------------------------------------------------
    let opened: Kind | null = null;
    if (word === 'define') {
      const d = /^(object|method|function)\b/i.exec(rest);
      if (d) opened = d[1].toLowerCase() as Kind;
    } else if (word === 'setup' || word === 'layout') {
      if (/^form\b/i.test(rest)) opened = 'form';
    } else if (word === 'frame') {
      if (/^\./.test(rest)) opened = 'frame';
    } else if (word === 'if') {
      if (/\bthen\b/i.test(rest)) opened = 'if'; // "if (…) golabel /X" does not open a block
      else if (rest === '' || isBareCondition(rest)) {
        const added = rest === '' ? ' () then' : ' then';
        const complete: Fix = {
          title: rest === '' ? "Complete the 'if' block" : "Add 'then'",
          edits: [{ line: st.endLine, startCol: endOfCode, endCol: endOfCode, text: added }],
        };
        const fixes = [complete];
        if (rest === '') fixes.push({ title: "Remove 'if'", edits: [{ line: st.line, startCol: st.startCol, endCol: wordEnd, text: '' }] });
        problems.push({
          line: st.line, startCol: st.startCol, endCol: st.line === st.endLine ? endOfCode : st.endCol,
          message: rest === '' ? "Incomplete 'if': a condition and 'then' are missing" : "'then' is missing after the condition of 'if'",
          fixes,
        });
        stack.push({ kind: 'if', line: st.line, startCol: st.startCol, endCol: st.endCol, incomplete: complete });
        continue;
      }
    } else if (word === 'do') {
      opened = 'do';
    } else if (word === 'handle') {
      opened = 'handle';
    }
    if (opened) {
      if (TOP_LEVEL.includes(opened)) {
        for (let k = stack.length - 1; k >= 0; k--) {
          unclosed(stack[k], `before '${INFO[opened].open}' ${where}`, prevEndLine);
        }
        stack.length = 0;
      }
      stack.push({ kind: opened, line: st.line, startCol: st.startCol, endCol: st.endCol });
      continue;
    }

    // --- closers ---------------------------------------------------------
    if (CLOSERS[word]) {
      const idx = lastIndexOfKind(CLOSERS[word]);
      if (idx === -1) {
        const expected = CLOSERS[word].map(k => `'${INFO[k].open}'`).join(' or ');
        problems.push({
          line: st.line, startCol: st.startCol, endCol: wordEnd,
          message: `'${word}' has no matching ${expected}`,
        });
      } else {
        for (let k = stack.length - 1; k > idx; k--) unclosed(stack[k], `before '${word}' ${where}`, prevEndLine);
        stack.length = idx;
      }
      continue;
    }

    // --- else / elseif / elsehandle ----------------------------------------
    if (word === 'else' || word === 'elseif' || word === 'elsehandle') {
      const need: Kind = word === 'elsehandle' ? 'handle' : 'if';
      const idx = lastIndexOfKind([need]);
      if (idx === -1) {
        problems.push({
          line: st.line, startCol: st.startCol, endCol: wordEnd,
          message: `'${word}' without a matching '${INFO[need].open}'`,
        });
      } else {
        for (let k = stack.length - 1; k > idx; k--) unclosed(stack[k], `before '${word}' ${where}`, prevEndLine);
        stack.length = idx + 1;
      }
      if (word === 'elseif' && !/\bthen\b/i.test(rest) && (rest === '' || isBareCondition(rest))) {
        const added = rest === '' ? ' () then' : ' then';
        problems.push({
          line: st.line, startCol: st.startCol, endCol: wordEnd,
          message: "'then' is missing after the condition of 'elseif'",
          fixes: [{ title: "Add 'then'", edits: [{ line: st.endLine, startCol: endOfCode, endCol: endOfCode, text: added }] }],
        });
      }
      continue;
    }

    // --- break / skip ------------------------------------------------------
    if (word === 'break' || word === 'skip' || word === 'breakif' || word === 'skipif') {
      if (lastIndexOfKind(['do']) === -1) {
        problems.push({
          line: st.line, startCol: st.startCol, endCol: wordEnd,
          message: `'${word}' outside of a 'do' loop`,
        });
      }
    }
  }

  // Whatever is still open at the end of the file
  for (let k = stack.length - 1; k >= 0; k--) unclosed(stack[k], 'before the end of the file', lastEnd);

  return problems.sort((a, b) => a.line - b.line || a.startCol - b.startCol);
}