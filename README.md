# Orbiz

Un petit orbe flottant pour Windows, toujours à portée de souris.

- **Un clic** (sur l'orbe, ou sur l'icône de notification en mode discret) : un anneau de raccourcis (apps, programmes, fenêtres d'Orbiz), configurable dans `%APPDATA%\orbiz\actions.json`. Les raccourcis peuvent être rangés dans des **dossiers** (`kind: folder`, `items: [...]`) : un clic sur un dossier ouvre un autre anneau, le centre (ou Échap) revient en arrière.
- **Chat IA** (clé API OpenAI) qui peut piloter un navigateur et les apps compatibles [iris-link](https://github.com/Iris-universe/iris-briques) ; dépenses estimées et limite de coût par message.
- **Notes** et **mini navigateur** dans des fenêtres flottantes à transparence réglable, avec des raccourcis globaux (Ctrl+Maj+Espace, Ctrl+Maj+N, Ctrl+Maj+B).

[Electron](https://www.electronjs.org), Windows uniquement. Installer : `npm install` (Node 22.12 ou plus récent), lancer : `Orbiz.vbs` (ou `npm start`). Le pilotage des apps attend `iris-link` dans le dossier parent (`../iris-link`).
