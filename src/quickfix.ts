import * as vscode from 'vscode';
import { analyze } from './analyzer';

// Offers a Quick Fix (light bulb, Ctrl+.) on the "never closed" errors:
// it inserts the missing closing keyword.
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
      const fix = problem?.fix;
      if (!fix) continue;

      const action = new vscode.CodeAction(fix.title, vscode.CodeActionKind.QuickFix);
      action.diagnostics = [diagnostic];
      action.isPreferred = true;
      action.edit = new vscode.WorkspaceEdit();
      // Insert a new line at the end of the line "afterLine"
      const endOfLine = document.lineAt(fix.afterLine).range.end;
      action.edit.insert(document.uri, endOfLine, eol + fix.text);
      actions.push(action);
    }
    return actions;
  }
}