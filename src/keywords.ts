// Keywords offered as completion suggestions.
// Pure data: this file does not depend on VS Code.

export interface Keyword {
  word: string;
  kind: 'keyword' | 'operator' | 'type';
  detail: string; // short description shown next to the suggestion
}

export const KEYWORDS: Keyword[] = [
  // Closing keywords
  { word: 'endobject',   kind: 'keyword', detail: 'Close a "define object" block' },
  { word: 'endmethod',   kind: 'keyword', detail: 'Close a "define method" block' },
  { word: 'endfunction', kind: 'keyword', detail: 'Close a "define function" block' },
  { word: 'endif',       kind: 'keyword', detail: 'Close an "if" block' },
  { word: 'enddo',       kind: 'keyword', detail: 'Close a "do" loop' },
  { word: 'endhandle',   kind: 'keyword', detail: 'Close a "handle" block' },
  { word: 'exit',        kind: 'keyword', detail: 'Close a form or a frame' },

  // Branches and flow
  { word: 'then',        kind: 'keyword', detail: 'End of an "if" condition' },
  { word: 'else',        kind: 'keyword', detail: 'Alternative branch of an "if"' },
  { word: 'elseif',      kind: 'keyword', detail: 'Additional condition of an "if"' },
  { word: 'elsehandle',  kind: 'keyword', detail: 'Alternative branch of a "handle"' },
  { word: 'return',      kind: 'keyword', detail: 'Return of a method or function' },
  { word: 'break',       kind: 'keyword', detail: 'Leave the current "do" loop' },
  { word: 'skip',        kind: 'keyword', detail: 'Go to the next iteration of the "do" loop' },

  // Comparison and logical operators
  { word: 'eq',  kind: 'operator', detail: 'Equal to' },
  { word: 'ne',  kind: 'operator', detail: 'Not equal to' },
  { word: 'neq', kind: 'operator', detail: 'Not equal to (same as ne)' },
  { word: 'lt',  kind: 'operator', detail: 'Less than' },
  { word: 'gt',  kind: 'operator', detail: 'Greater than' },
  { word: 'le',  kind: 'operator', detail: 'Less than or equal to' },
  { word: 'leq', kind: 'operator', detail: 'Less than or equal to (same as le)' },
  { word: 'ge',  kind: 'operator', detail: 'Greater than or equal to' },
  { word: 'geq', kind: 'operator', detail: 'Greater than or equal to (same as ge)' },
  { word: 'and', kind: 'operator', detail: 'Logical AND' },
  { word: 'or',  kind: 'operator', detail: 'Logical OR' },
  { word: 'not', kind: 'operator', detail: 'Logical NOT' },

];

export const TYPES: Keyword[] = [
  { word: 'boolean', kind: 'type', detail: 'Boolean variable type' },
  { word: 'real', kind: 'type', detail: 'Real variable type' },
  { word: 'string', kind: 'type', detail: 'String variable type' },
  { word: 'array', kind: 'type', detail: 'Array variable type' },
  { word: 'dbref', kind: 'type', detail: 'Database reference variable type' },
]