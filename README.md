# PML (AVEVA E3D) Language Support

Extension VS Code pour le **PML**, le langage de personnalisation d'AVEVA E3D.

> Projet personnel, non officiel et non affilié à AVEVA.

Fichiers reconnus : `.pmlfrm` `.pmlobj` `.pmlfnc` `.pmlmac`

## Ce que fait l'extension

**Coloration syntaxique**
Insensible à la casse, comme le PML. Couvre les commentaires (`--`, `$*`, `$( … $)`), les variables (`!locale`, `!!globale`, `!this`), les chaînes (`'…'` et `|…|`), `define object | method | function`, les structures de contrôle, et le DSL de formulaires (`setup form`, gadgets, mots de layout). Le contenu des callbacks (`callback |!this.action()|`) est coloré comme du PML.

**Détection d'erreurs de structure**
Souligne en rouge, et liste dans le panneau Problèmes :
- un bloc jamais fermé (`define method` sans `endmethod`, `if … then` sans `endif`, `do` sans `enddo`, `frame` ou `setup form` sans `exit`, `handle` sans `endhandle`) ;
- un fermeur en trop ;
- un `else` ou `elseif` hors d'un `if` ;
- un `break` ou `skip` hors d'une boucle `do`.

Les commentaires et le contenu des chaînes sont ignorés.

**Snippets**
Ils s'affichent par famille de préfixes : tape `define`, `gadget`, `do` ou `if` pour voir toutes les possibilités.

| Préfixe | Insère |
|---|---|
| `defineobject` | `define object … endobject` |
| `definemethod` | méthode avec en-tête de commentaire (reconnaît `init`) |
| `definefunction` | fonction avec en-tête de commentaire |
| `setupform` | formulaire complet avec méthode `.init()` |
| `member`, `newobject` | membre, instanciation d'objet |
| `if`, `ifelse` | conditions |
| `dofrom`, `dovalues`, `doindex` | boucles |
| `skipif`, `breakif`, `handle` | contrôle de flux |
| `gadgetframe`, `gadgetbutton`, `gadgettext`, `gadgettoggle`, `gadgetoption`, `gadgetlist`, `gadgetparagraph` | gadgets de formulaire |

**Modèle à la création d'un fichier**
Un nouveau fichier `.pmlfnc`, `.pmlobj` ou `.pmlfrm` vide, créé depuis VS Code, est prérempli avec le nom du fichier comme nom de fonction, d'objet ou de formulaire.

**Confort d'édition**
Indentation automatique, repli des blocs, fermeture automatique de `( ) [ ] { } ' |`.

## Réglages

| Réglage | Par défaut | Rôle |
|---|---|---|
| `pml.diagnostics.enable` | `true` | active la détection d'erreurs |
| `pml.newFileTemplate.enable` | `true` | active le modèle des nouveaux fichiers |

## Développement

```
npm install
npm run compile
```

Puis **F5** : une fenêtre « Extension Development Host » s'ouvre sur `samples/`, un terrain libre pour tester l'extension.

- Après modification de la grammaire ou des snippets : `Ctrl+Shift+P` → *Developer: Reload Window*.
- Pour voir la catégorie (scope) d'un mot : `Ctrl+Shift+P` → *Developer: Inspect Editor Tokens and Scopes*.
- Pour fabriquer le paquet : `npx @vscode/vsce package`. Pense à changer `publisher` dans `package.json`.

## Structure

```
package.json                  manifeste : langage, grammaire, snippets, réglages
language-configuration.json   commentaires, parenthèses, indentation
syntaxes/pml.tmLanguage.json  grammaire de coloration (source.pml)
snippets/pml.json             snippets
src/analyzer.ts               analyse de la structure (blocs ouverts / fermés)
src/templates.ts              modèles des nouveaux fichiers
src/extension.ts              liaison avec VS Code
samples/                      fichiers d'exemple pour tester l'extension
.vscode/                      lancement et compilation (F5)
```

## Limites connues

- Les commandes PML1 (`NEW EQUI`, `NAME`…) ne sont pas colorées : seules les structures PML2 le sont.
- Les chaînes ne sont pas multi-lignes (elles se terminent en fin de ligne).
- Seules quelques abréviations PML sont reconnues (`para`, `wid`, `hei`, `tagwid`).
- La détection d'erreurs part de ces hypothèses : `exit` ferme un `frame` ou un formulaire, et un `if` sans `then` n'ouvre pas de bloc. Si elle souligne du code correct, désactive-la avec le réglage ci-dessus et ouvre une issue avec la ligne concernée.
- Les modèles ne se déclenchent que pour les fichiers créés dans VS Code.

## Prochaines étapes

1. Détection d'erreurs plus poussée (chaînes non fermées, parenthèses, `if` sans `then`).
2. Mémorisation des variables par scope, avec autocomplétion de `!this.` (membres, gadgets, méthodes).
3. Aller à la définition et trouver les références.
4. Plus tard : aperçu des formulaires, vue Outline, appels entre fichiers.

## Licence

MIT, voir [LICENSE](LICENSE).