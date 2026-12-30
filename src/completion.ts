// What to suggest at a given position of a PML file.
// This file does NOT depend on VS Code: it takes text and a position, and returns plain suggestions.


//TODO see if types is relevant to add aor if it can be considered as a simple keyword
// import { KEYWORDS, TYPES } from './keywords';
import { KEYWORDS } from './keywords';
import { buildSymbols, scopeAt, Callable, FileSymbols } from './symbol';

export type SuggestionKind = 'keyword' | 'operator' | 'type' | 'variable' | 'member' | 'gadget' | 'method';

export interface Suggestion {
  label: string;
  kind: SuggestionKind;
  detail?: string;   // grey text shown next to the suggestion
  insert?: string;   // snippet text to insert instead of the label ($0 = final cursor position)
  replaceFrom?: number; // column where the replaced text starts, when it is not just the current word
}

// "(!a is string, !b) is boolean"
function signature(c: Callable): string {
  const params = c.params.map(p => p.name + (p.type ? ` is ${p.type}` : '')).join(', ');
  return `(${params})` + (c.returnType ? ` is ${c.returnType}` : '');
}

// Only objects and forms have a "!this" (not macros or functions)
function hasThis(symbols: FileSymbols): boolean {
  return symbols.kind === 'object' || symbols.kind === 'form';
}
// After "!this.": the members, gadgets and methods declared in this file
function thisSuggestions(symbols: FileSymbols): Suggestion[] {
  const out: Suggestion[] = [];
  if (!hasThis(symbols)) return [];
  for (const m of symbols.members) {
    out.push({
      label: m.name,
      kind: m.kind,
      detail: m.kind === 'gadget' ? `gadget · ${m.type}` : `member · ${m.type ?? 'unknown type'}`,
    });
  }
  for (const f of symbols.methods) {
    out.push({ label: f.name, kind: 'method', detail: signature(f), insert: `${f.name}($0)` });
  }
  return out;
}

// After "!" or "!!": the variables that exist at this point
function variableSuggestions(symbols: FileSymbols, line: number, tokenCol: number, global: boolean): Suggestion[] {
  if (global) {
    return [
      ...symbols.globals.map(g => ({
        label: g.name, kind: 'variable' as const, detail: g.type ? `global · ${g.type}` : 'global',
      })),
      ...symbols.functions.map(f => ({
        label: f.name, kind: 'method' as const, detail: signature(f), insert: `${f.name}($0)`,
      })),
    ];
  }

  const scope = scopeAt(symbols, line);
  if (scope && line === scope.startLine) return []; // typing the signature itself

  const out: Suggestion[] = [];
    if (scope && hasThis(symbols) && symbols.methods.includes(scope)) {
    out.push({ label: '!this', kind: 'variable', detail: symbols.name ? `this · ${symbols.name}` : 'this' });
  }
  for (const v of scope ? scope.locals : symbols.topLevel) {
    if (v.line > line) continue;                          // not created yet
    if (v.line === line && v.col === tokenCol) continue;  // the word being typed right now
    out.push({ label: v.name, kind: 'variable', detail: v.type ?? 'unknown type' });
  }
  return out;
}

export function completionsAt(text: string, line: number, character: number): Suggestion[] {
  const before = (text.split(/\r?\n/)[line] ?? '').slice(0, character);

  // 1. "!this." -> what the file declares
  if (/(?<![\w.])!this\.\w*$/i.test(before)) return thisSuggestions(buildSymbols(text));

  // 2. any other ".name" (member names, chained access, numbers...) -> nothing to suggest
  if (/\.\w*$/.test(before)) return [];

  // 3. "!name" or "!!name" -> variables
  const v = /(?<![\w.$])(!{1,2})\w*$/.exec(before);
  if (v) {
    // The labels contain the "!" or "!!", so the ones already typed have to be replaced too
    const tokenCol = before.length - v[0].length;
    return variableSuggestions(buildSymbols(text), line, tokenCol, v[1] === '!!')
      .map(s => ({ ...s, replaceFrom: tokenCol }));
  }

  // 4. after "is" -> types
  // TODO for the moment, no TYPE has been added in keywords.ts, so this is commented out. If we add types, uncomment this and add them to keywords.ts
//   if (/(?<![\w.!$])is\s+\w*$/i.test(before)) {
//     return TYPES.map(t => ({ label: t.name, kind: 'type' as const, detail: t.detail }));
//   }

  // 5. everywhere else -> keywords and operators
  return KEYWORDS.map(k => ({ label: k.word, kind: k.kind, detail: k.detail }));
}