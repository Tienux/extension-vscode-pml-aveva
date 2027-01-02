import * as vscode from 'vscode';
import { analyze } from './analyzer';
import { checkVariables } from './symbol';
import { symbolAt, Location } from './navigation';
import { templateFor } from './templates';
import { completionsAt, Suggestion, SuggestionKind } from './completion';
import { PmlQuickFixProvider } from './quickfix';

// overcommented file because i was learning the API
// Don't mind the comments

const TIMEBETWEENKEYSTROKES = 300; // ms

const toRange = (l: Location) => new vscode.Range(l.line, l.startCol, l.line, l.endCol);

// activate is called when the extension is activated, it sets up the diagnostics, the new file template and the suggestions
export function activate(context: vscode.ExtensionContext) {
  const collection = vscode.languages.createDiagnosticCollection('pml');
  const timers = new Map<string, NodeJS.Timeout>();

  // ---- Error detection -------------------------------------------------
  const refresh = (doc: vscode.TextDocument) => {
    // Check if it is a PML file (VS Code sets the languageId from the file extension)
    if (doc.languageId !== 'pml') return;
    // Check if diagnostics are enabled in the settings if not, clear the diagnostics for this document and return
    const enabled = vscode.workspace.getConfiguration('pml').get<boolean>('diagnostics.enable', true);
    if (!enabled) { collection.delete(doc.uri); return; }

    // get the text of the document and collect the problems: blocks (analyzer.ts) and variables (symbol.ts)
    const text = doc.getText();
    const diagnostics = [...analyze(text), ...checkVariables(text)].map(p => {
      // Create a vscode.Diagnostic object for each problem, diagnostic contains the range of the problem, the message, and the severity
      const d = new vscode.Diagnostic(
        new vscode.Range(p.line, p.startCol, p.line, p.endCol),
        p.message,
        p.warning ? vscode.DiagnosticSeverity.Warning : vscode.DiagnosticSeverity.Error
      );
      // Label shown next to the message ("pml"), also searchable in the Problems panel
      d.source = 'pml';
      if (p.unused) d.tags = [vscode.DiagnosticTag.Unnecessary];
      return d;
    });
    // Store array into the collection for this document's URI
    collection.set(doc.uri, diagnostics);
  };

  // Wait TIMEBETWEENKEYSTROKES ms after the last keystroke to avoid recalculating on every letter
  const refreshLater = (doc: vscode.TextDocument) => {
    const key = doc.uri.toString();
    clearTimeout(timers.get(key));
    timers.set(key, setTimeout(() => refresh(doc), TIMEBETWEENKEYSTROKES));
  };

  // ---- Creation of new files -----------------------------------
  // async to fill a new file with the template if it is empty and has a recognized extension
  const fillNewFile = async (uri: vscode.Uri) => {
    // check if templateFor returns a template for this file extension, if not return to avoid filling doc
    const template = templateFor(uri.fsPath);
    if (!template) return;
    try {
      // open the document and check if it is empty, if not return to avoid overwriting existing content
      const doc = await vscode.workspace.openTextDocument(uri);
      if (doc.getText().trim() !== '') return;
      const editor = await vscode.window.showTextDocument(doc, { preview: false });
      await editor.insertSnippet(new vscode.SnippetString(template), new vscode.Position(0, 0));
    } catch {
      // folder, file deleted in the meantime, ignore
    }
  };

  // ---- Suggestions -----------------------------------------------------------
  // completion.ts decides what to suggest (keywords, types, variables, members...).
  // Here we only turn its plain suggestions into VS Code completion items.
  const KINDS: Record<SuggestionKind, vscode.CompletionItemKind> = {
    keyword: vscode.CompletionItemKind.Keyword,
    operator: vscode.CompletionItemKind.Operator,
    type: vscode.CompletionItemKind.Class,
    variable: vscode.CompletionItemKind.Variable,
    member: vscode.CompletionItemKind.Field,
    gadget: vscode.CompletionItemKind.Property,
    method: vscode.CompletionItemKind.Method,
  };
  const toItem = (s: Suggestion, index: number, document: vscode.TextDocument, position: vscode.Position): vscode.CompletionItem => {
    const item = new vscode.CompletionItem(s.label, KINDS[s.kind]);
    item.detail = s.detail;
    // $0 in "insert" marks where the cursor ends up, so it has to be a snippet
    if (s.insert) item.insertText = new vscode.SnippetString(s.insert);
    // By default VS Code only replaces the current word, which does not include the "!"
    if (s.replaceFrom !== undefined) {
      const start = new vscode.Position(position.line, s.replaceFrom);
      const rest = document.lineAt(position.line).text.slice(position.character);
      const end = position.translate(0, /^\w*/.exec(rest)![0].length);
      // two ranges so that the user setting "editor.suggest.insertMode" keeps working
      item.range = { inserting: new vscode.Range(start, position), replacing: new vscode.Range(start, end) };
    }
    // keep the order given by completion.ts when several suggestions match equally well
    item.sortText = String(index).padStart(4, '0');
    return item;
  };

  // for each open document, call refresh to analyze it and show diagnostics
  vscode.workspace.textDocuments.forEach(refresh);

  // Register the event listeners and the providers.
  // Everything pushed into context.subscriptions is released automatically
  // when the extension is deactivated, which is why deactivate() below can stay empty.
  context.subscriptions.push(
    collection,
    // '.' and '!' are the characters that open the suggestion list by themselves
    vscode.languages.registerCompletionItemProvider('pml', {
      provideCompletionItems(document, position, _token, context) {
        const suggestions = completionsAt(document.getText(), position.line, position.character);
        // a space only opens the list when types are expected (after "is")
        if (context.triggerCharacter === ' ' && suggestions.some(s => s.kind !== 'type')) return [];
        return suggestions.map((s, i) => toItem(s, i, document, position));
      }
    }, '.', '!', ' '),
    // Go to definition (Ctrl+click), references (Shift+F12) and highlights
    vscode.languages.registerDefinitionProvider('pml', {
      provideDefinition(document, position) {
        const def = symbolAt(document.getText(), position.line, position.character)?.definition;
        return def && new vscode.Location(document.uri, toRange(def));
      }
    }),
    vscode.languages.registerReferenceProvider('pml', {
      provideReferences(document, position, context) {
        const found = symbolAt(document.getText(), position.line, position.character);
        return found?.references
          .filter(r => context.includeDeclaration || r !== found.definition)
          .map(r => new vscode.Location(document.uri, toRange(r)));
      }
    }),
    vscode.languages.registerDocumentHighlightProvider('pml', {
      provideDocumentHighlights(document, position) {
        return symbolAt(document.getText(), position.line, position.character)?.references
          .map(r => new vscode.DocumentHighlight(toRange(r)));
      }
    }),
    vscode.languages.registerCodeActionsProvider('pml', new PmlQuickFixProvider(), {
      providedCodeActionKinds: PmlQuickFixProvider.providedCodeActionKinds
    }),
    vscode.workspace.onDidOpenTextDocument(refresh),
    vscode.workspace.onDidChangeTextDocument(e => refreshLater(e.document)),
    vscode.workspace.onDidCloseTextDocument(doc => collection.delete(doc.uri)),
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration('pml.diagnostics')) vscode.workspace.textDocuments.forEach(refresh);
    }),
    vscode.workspace.onDidCreateFiles(async e => {
      const enabled = vscode.workspace.getConfiguration('pml').get<boolean>('newFileTemplate.enable', true);
      if (!enabled) return;
      for (const uri of e.files) await fillNewFile(uri);
    })
  );
}

export function deactivate() {}