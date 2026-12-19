// Modèles insérés à la création d'un fichier PML vide.
// Ce fichier ne dépend PAS de VS Code : il prend un nom de fichier et renvoie le texte d'un snippet.

const LINE = '-'.repeat(86);

// En-tête de méthode / fonction, au même format que dans le code existant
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

// Renvoie le modèle (syntaxe snippet VS Code : $1, ${2:texte}, $0) pour ce nom de fichier,
// ou undefined s'il n'y a pas de modèle pour ce type de fichier.
export function templateFor(filePath: string): string | undefined {
  const fileName = filePath.replace(/^.*[\\/]/, '');
  const m = /^(.+)\.(pmlfnc|pmlobj|pmlfrm)$/i.exec(fileName);
  if (!m) return undefined;

  // Le nom du fichier devient le nom de la fonction / de l'objet / du formulaire.
  // On remplace les caractères interdits dans un nom PML par « _ ».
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
