import * as vscode from 'vscode';
import { analyze } from './analyzer';

// Offers a Quick Fix (light bulb, Ctrl+.) on the errors that have one:
// missing closing keyword, incomplete "if", "then" without "if".
export class PmlQuickFixProvider implements vscode.CodeActionProvider {
  static readonly providedCodeActionKinds = [vscode.CodeActionKind.QuickFix];

  provideCodeActions(
    document: vscode.TextDocument,
    _range: vscode.Range,
    context: vscode.CodeActionContext
  ): vscode.CodeAction[] {
    // Only look at the errors reported by this extension
    const ours = context.diagnostics.filter(d => d.source === 'pml');
    if (ours.length === 0) return [];

    // Analyze again to find the fix that goes with each error
    const problems = analyze(document.getText());
    const eol = document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n';
    const actions: vscode.CodeAction[] = [];

    for (const diagnostic of ours) {
      const problem = problems.find(p =>
        p.line === diagnostic.range.start.line &&
        p.startCol === diagnostic.range.start.character &&
        p.message === diagnostic.message);
      (problem?.fixes ?? []).forEach((fix, index) => {
        const action = new vscode.CodeAction(fix.title, vscode.CodeActionKind.QuickFix);
        action.diagnostics = [diagnostic];
        action.isPreferred = index === 0;
        action.edit = new vscode.WorkspaceEdit();
        for (const e of fix.edits) {
          action.edit.replace(document.uri, new vscode.Range(e.line, e.startCol, e.line, e.endCol), e.text.replace(/\n/g, eol));
        }
        actions.push(action);
      });
    }

    return actions;
  }
}