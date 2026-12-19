import * as vscode from 'vscode';
import { analyze } from './analyzer';
import { templateFor } from './templates';

export function activate(context: vscode.ExtensionContext) {
  const collection = vscode.languages.createDiagnosticCollection('pml');
  const timers = new Map<string, NodeJS.Timeout>();

  // ---- Détection d'erreurs -------------------------------------------------
  const refresh = (doc: vscode.TextDocument) => {
    if (doc.languageId !== 'pml') return;
    const enabled = vscode.workspace.getConfiguration('pml').get<boolean>('diagnostics.enable', true);
    if (!enabled) { collection.delete(doc.uri); return; }

    const diagnostics = analyze(doc.getText()).map(p => {
      const d = new vscode.Diagnostic(
        new vscode.Range(p.line, p.startCol, p.line, p.endCol),
        p.message,
        vscode.DiagnosticSeverity.Error
      );
      d.source = 'pml';
      return d;
    });
    collection.set(doc.uri, diagnostics);
  };

  // On attend 300 ms après la dernière frappe pour ne pas recalculer à chaque lettre
  const refreshLater = (doc: vscode.TextDocument) => {
    const key = doc.uri.toString();
    clearTimeout(timers.get(key));
    timers.set(key, setTimeout(() => refresh(doc), 300));
  };

  // ---- Modèle à la création d'un fichier -----------------------------------
  const fillNewFile = async (uri: vscode.Uri) => {
    const template = templateFor(uri.fsPath);
    if (!template) return;
    try {
      const doc = await vscode.workspace.openTextDocument(uri);
      if (doc.getText().trim() !== '') return; // fichier copié ou déjà rempli : on n'y touche pas
      const editor = await vscode.window.showTextDocument(doc, { preview: false });
      await editor.insertSnippet(new vscode.SnippetString(template), new vscode.Position(0, 0));
    } catch {
      // dossier, fichier supprimé entre-temps, etc. : on ignore
    }
  };

  vscode.workspace.textDocuments.forEach(refresh);
  context.subscriptions.push(
    collection,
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
