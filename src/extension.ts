import * as vscode from 'vscode';
import { analyze } from './analyzer';
import { templateFor } from './templates';
import { KEYWORDS } from './keywords';
import { PmlQuickFixProvider } from './quickfix';

// overcommented file because i was learning the API
// Don't mind the comments

const TIMEBETWEENKEYSTROKES = 300; // ms

// activate is called when the extension is activated, it sets up the diagnostics and new file template features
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

    // get the text of the document and call analyze from analyzer.ts to get the problems
    const diagnostics = analyze(doc.getText()).map(p => {
      // Create a vscode.Diagnostic object for each problem, diagnostic contains the range of the problem, the message, and the severity (Error)
      const d = new vscode.Diagnostic(
        new vscode.Range(p.line, p.startCol, p.line, p.endCol),
        p.message,
        vscode.DiagnosticSeverity.Error
      );
      // Label shown next to the message ("pml"), also searchable in the Problems panel
      d.source = 'pml';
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

  // ---- Keyword suggestions ---------------------------------------------------
  // Closing keywords, branches and operators are always suggested, even if the word
  // does not appear yet in the file.
  const keywordItems = KEYWORDS.map(k => {
    const kind = k.kind === 'operator' ? vscode.CompletionItemKind.Operator : vscode.CompletionItemKind.Keyword;
    const item = new vscode.CompletionItem(k.word, kind);
    item.detail = k.detail;
    return item;
  });

  // for each open document, call refresh to analyze it and show diagnostics
  vscode.workspace.textDocuments.forEach(refresh);

  // Register the event listeners and the keyword suggestions.
  // Everything pushed into context.subscriptions is released automatically
  // when the extension is deactivated, which is why deactivate() below can stay empty.
  context.subscriptions.push(
    collection,
    vscode.languages.registerCompletionItemProvider('pml', { provideCompletionItems: () => keywordItems }),
    vscode.workspace.onDidOpenTextDocument(refresh),
    vscode.languages.registerCodeActionsProvider('pml', new PmlQuickFixProvider(), { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }),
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