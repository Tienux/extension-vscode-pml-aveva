// Template insertion for new PML files. This file does not depend on VS Code

const LINE = '-'.repeat(86);

// Header banner for a new method or function
function banner(label: string, name: string, description: string): string {
  return [
    LINE,
    '--',
    '-- ' + (label + ':').padEnd(13) + name,
    '--',
    '-- Description: ' + description,
    '--',
    LINE,
  ].join('\n');
}

// return a template for a new PML file based on its extension (pmlfnc, pmlobj, pmlfrm)
export function templateFor(filePath: string): string | undefined {
  const fileName = filePath.replace(/^.*[\\/]/, '');
  const m = /^(.+)\.(pmlfnc|pmlobj|pmlfrm)$/i.exec(fileName);
  if (!m) return undefined;

  // file name become the name of the object, method or function
  const name = m[1].replace(/\W/g, '_');

  let lines: string[];
  switch (m[2].toLowerCase()) {
    case 'pmlfnc':
      lines = [
        banner('Function', '!!' + name, '${1:TODO}'),
        'define function !!' + name + '(${2})',
        '\t$0',
        'endfunction',
      ];
      break;
    case 'pmlobj':
      lines = [
        'define object ' + name,
        '\t$0',
        'endobject',
      ];
      break;
    default: // pmlfrm
      lines = [
        'setup form !!' + name + ' ${1|dialog,main,document,blockingdialog|}',
        "\ttitle '${2:Titre}'",
        '\t!this.initcall = |!this.init()|',
        '',
        '\t$0',
        '',
        'exit',
        '',
        banner('Method', '.init', 'Initialisation Method'),
        'define method .init()',
        'endmethod',
      ];
  }
  return lines.join('\n') + '\n';
}
