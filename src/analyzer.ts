// Analyse de la structure d'un fichier PML : blocs ouverts / fermés.
// Ce fichier ne dépend PAS de VS Code : il prend du texte et renvoie une liste de problèmes.

export interface Problem {
  line: number;      // numéro de ligne, à partir de 0
  startCol: number;  // colonne de début du soulignement
  endCol: number;    // colonne de fin du soulignement
  message: string;
}

type Kind = 'object' | 'method' | 'function' | 'form' | 'frame' | 'if' | 'do' | 'handle';

// Pour chaque type de bloc : comment il s'ouvre et comment il se ferme (pour les messages)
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

// Quel mot de fermeture peut fermer quel type de bloc
const CLOSERS: Record<string, Kind[]> = {
  endobject: ['object'],
  endmethod: ['method'],
  endfunction: ['function'],
  exit: ['form', 'frame'],
  endif: ['if'],
  enddo: ['do'],
  endhandle: ['handle'],
};

// Ces blocs ne peuvent pas être imbriqués dans un autre : un nouveau « define » = tout le reste est oublié
const TOP_LEVEL: Kind[] = ['object', 'method', 'function', 'form'];

interface Entry { kind: Kind; line: number; startCol: number; endCol: number; }
interface Statement { line: number; startCol: number; endCol: number; text: string; }

// ---------------------------------------------------------------------------
// Étape 1 : effacer commentaires et chaînes (remplacés par des espaces,
// pour que les colonnes restent justes).
// ---------------------------------------------------------------------------
export function stripCode(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const out: string[] = [];
  let inBlock = false; // dans un commentaire $( ... $)

  for (const line of lines) {
    if (!inBlock && /^\s*\$[pm]\b/i.test(line)) { // lignes $P (message) et $M (macro) : pas du code
      out.push(' '.repeat(line.length));
      continue;
    }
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
      if (c === "'" || c === '|') { // chaîne : jusqu'au même délimiteur, ou fin de ligne
        const end = line.indexOf(c, i + 1);
        const stop = end === -1 ? line.length : end + 1;
        res += ' '.repeat(stop - i);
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
// Étape 2 : regrouper les lignes (un « $ » en fin de ligne = la suite est sur la ligne d'après)
// ---------------------------------------------------------------------------
function toStatements(code: string[]): Statement[] {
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
    out.push({ line: i, startCol, endCol, text });
    i = j + 1;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Étape 3 : suivre les blocs avec une pile
// ---------------------------------------------------------------------------
export function analyze(text: string): Problem[] {
  const problems: Problem[] = [];
  const stack: Entry[] = [];

  const unclosed = (e: Entry, before: string) => {
    const { open, close } = INFO[e.kind];
    problems.push({
      line: e.line, startCol: e.startCol, endCol: e.endCol,
      message: `« ${open} » jamais fermé : il manque « ${close} » ${before}`,
    });
  };
  const lastIndexOfKind = (kinds: Kind[]) => {
    for (let k = stack.length - 1; k >= 0; k--) if (kinds.includes(stack[k].kind)) return k;
    return -1;
  };

  for (const st of toStatements(stripCode(text))) {
    const m = /^([a-z]+)\b\s*(.*)$/i.exec(st.text);
    if (!m) continue;
    const word = m[1].toLowerCase();
    const rest = m[2];
    const wordEnd = st.startCol + word.length;
    const where = `(ligne ${st.line + 1})`;

    // --- ouvreurs --------------------------------------------------------
    let opened: Kind | null = null;
    if (word === 'define') {
      const d = /^(object|method|function)\b/i.exec(rest);
      if (d) opened = d[1].toLowerCase() as Kind;
    } else if (word === 'setup' || word === 'layout') {
      if (/^form\b/i.test(rest)) opened = 'form';
    } else if (word === 'frame') {
      if (/^\./.test(rest)) opened = 'frame';
    } else if (word === 'if') {
      if (/\bthen\b/i.test(rest)) opened = 'if'; // « if (…) golabel /X » n'ouvre pas de bloc
    } else if (word === 'do') {
      opened = 'do';
    } else if (word === 'handle') {
      opened = 'handle';
    }
    if (opened) {
      if (TOP_LEVEL.includes(opened)) {
        for (let k = stack.length - 1; k >= 0; k--) {
          unclosed(stack[k], `avant « ${INFO[opened].open} » ${where}`);
        }
        stack.length = 0;
      }
      stack.push({ kind: opened, line: st.line, startCol: st.startCol, endCol: st.endCol });
      continue;
    }

    // --- fermeurs --------------------------------------------------------
    if (CLOSERS[word]) {
      const idx = lastIndexOfKind(CLOSERS[word]);
      if (idx === -1) {
        const expected = CLOSERS[word].map(k => `« ${INFO[k].open} »`).join(' ou ');
        problems.push({
          line: st.line, startCol: st.startCol, endCol: wordEnd,
          message: `« ${word} » sans ${expected} correspondant`,
        });
      } else {
        for (let k = stack.length - 1; k > idx; k--) unclosed(stack[k], `avant « ${word} » ${where}`);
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
          message: `« ${word} » en dehors d'un « ${INFO[need].open} »`,
        });
      } else {
        for (let k = stack.length - 1; k > idx; k--) unclosed(stack[k], `avant « ${word} » ${where}`);
        stack.length = idx + 1;
      }
      continue;
    }

    // --- break / skip ------------------------------------------------------
    if (word === 'break' || word === 'skip' || word === 'breakif' || word === 'skipif') {
      if (lastIndexOfKind(['do']) === -1) {
        problems.push({
          line: st.line, startCol: st.startCol, endCol: wordEnd,
          message: `« ${word} » en dehors d'une boucle « do »`,
        });
      }
    }
  }

  // Ce qui reste ouvert à la fin du fichier
  for (let k = stack.length - 1; k >= 0; k--) unclosed(stack[k], 'avant la fin du fichier');

  return problems.sort((a, b) => a.line - b.line || a.startCol - b.startCol);
}
