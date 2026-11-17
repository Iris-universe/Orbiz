# Orbiz (Electron)

Orbe flottant pour Windows : un clic ouvre un anneau de raccourcis ; chat IA (API OpenAI) qui pilote IrisBrowser et les apps compatibles iris-link ; notes ; mini navigateur. **Electron** (revenu d'une version Rust/Tauri le 2026-11-17 : moins de bugs). Lancement : `Orbiz.vbs` (aussi au démarrage de Windows : clé `HKCU\…\Run\Orbiz` = `wscript.exe "…\Orbiz.vbs"`).

## Données (`%APPDATA%\orbiz`)
- `actions.json` : **boutons de l'orbe** (créé avec les boutons par défaut de `actions.js` ; les raccourcis perso s'ajoutent ici, jamais dans le code). Types : `overlay`, `iris` (`exe` ou `electron`), `irisbrowser`, `exe`, `open`. `actions.log` : journal des clics.
- `chat.json` (clé API chiffrée safeStorage ; une clé `dpapi:` laissée par la version Rust est déchiffrée une fois via PowerShell puis rechiffrée), `usage.json`, `chat-errors.log`, `notes.json`, `state.json` (position de l'orbe visible, `discret`), `overlays.json` (positions des fenêtres + `opacity.{chat,notes,browser}`).

## Code
- `main.js` : orbe (physique : glisser, lancer, rebonds, ressort), icône de notification + menu, raccourcis globaux (Ctrl+Maj+Espace chat, Ctrl+Maj+N notes, Ctrl+Maj+B mini navigateur), démarrage avec Windows, quitter avec animation.
- **Mode discret (par défaut)** : orbe caché ; clic sur l'icône de notification (ou relancer Orbiz) = `summon` : il apparaît au-dessus de la zone de notification, anneau ouvert, et se recache quand l'anneau se ferme (`hideLater`). Case « Orbe toujours visible » dans le menu de l'icône (`setDiscret`).
- `actions.js` : lecture de `actions.json` et lancement des boutons.
- `overlays.js` : fenêtres chat / notes / browser (fermer = cacher), transparence mémorisée : chat et notes = opacité du fond (`--a`, curseur `.op-slider` de `apps/overlay.css`), mini navigateur = toute la fenêtre (`setOpacity`).
- `apps/chat/service.js` : boucle agentique OpenAI Responses (streaming), outils du navigateur (`browser-control.js`) + apps iris-link (`../iris-link/assistant.js`), compactage, limite de coût par message.

## Tester
Variable `ELECTRON_RUN_AS_NODE` présente dans le terminal de l'éditeur : lancer avec `env -u ELECTRON_RUN_AS_NODE node_modules/electron/dist/electron.exe . --remote-debugging-port=9333`, puis piloter les pages par CDP (`http://127.0.0.1:9333/json`). Relancer un second Orbiz = clic sur l'icône (test du mode discret). Ensuite remettre les données de l'utilisateur et relancer Orbiz normalement (`wscript Orbiz.vbs`) : c'est son app de tous les jours.
