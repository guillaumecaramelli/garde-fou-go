# garde-fou-go

Mod Claude Code qui retient 6 actions à risque et te demande **Go** ou **Annuler** avant chacune.

| # | Risque | Action retenue |
|---|---|---|
| 1 | 🔴 | Envoyer un message en ton nom (mail, SMS, WhatsApp, iMessage, Slack… tout outil MCP « send / reply / forward / schedule_message », et un message à une autre session Claude) |
| 2 | 🔴 | Supprimer des fichiers (`rm`, `del`, `Remove-Item`, `rmdir`, `git clean`…), aussi par Monitor, Desktop Commander ou le terminal de l'appli |
| 3 | 🔴 | Publier, déployer ou partager (`git push`, PR, `npm publish`, Vercel, Netlify, Render, Hostinger, outils MCP « deploy / publish / share / push_files ») |
| 4 | 🟠 | Créer, modifier, déplacer ou supprimer dans Notion (les lectures passent) |
| 5 | 🟠 | Tuer un programme (`taskkill`, `Stop-Process`, `kill`, `.Kill()`) |
| 6 | 🟠 | Écrire dans les réglages de Claude (dossiers `.claude` sauf mémoire et plans, `claude plugin disable…`, réglages et mode de permission de l'appli) |

## Installer

Dans une session Claude Code au terminal :

```
/plugin install garde-fou-go --marketplace guillaumecaramelli/garde-fou-go
```

Réponds `y` pour ajouter la source, puis Entrée pour la portée utilisateur. Depuis un shell :

```
claude plugin install garde-fou-go --marketplace guillaumecaramelli/garde-fou-go
```

Dans l'appli de bureau : + à côté de la zone de saisie, puis Plugins, Add marketplace avec `guillaumecaramelli/garde-fou-go`, puis Add plugin.

## Comment ça marche

- Sur l'ordinateur : un panneau « Garde-fou : ton Go ? » s'ouvre à côté du chat, avec deux boutons, **Annuler** et **Go**. Il montre quoi, à qui, et le contenu en une ligne (toutes les actions trouvées dans la commande). Un Go vaut pour cet appel seulement. Plusieurs actions en même temps : une à la fois, chacune son clic.
- Un Go cliqué moins d'une seconde après l'affichage d'une action est ignoré (double clic). Tant qu'une action attend, Claude ne peut pas piloter le clavier ou la souris.
- Seul un clic dans le panneau répond. (La boîte de question de l'appli n'est plus utilisée : en mode auto, elle se répondait toute seule avec le premier bouton.)
- Sans clic en 10 minutes, ou panneau fermé : refus. Panneau impossible à afficher : refus, et Claude doit te demander « go » dans le chat.
- Depuis le téléphone (Remote Control), où les boutons ne s'affichent pas : l'appel est refusé, le mod écrit lui-même dans la conversation ce qu'il a retenu, et Claude doit te demander « go ». Ton « go » tapé au téléphone (ou au terminal) laisse passer ce même appel, une seule fois, dans les 10 minutes.
- `/garde-fou` : l'état du mod (origine du dernier message, mode téléphone ou ordinateur, go en attente).
- Aucun appel de modèle : le mod ne coûte rien.

## Limites

C'est un garde-fou, pas une cage : un script écrit puis lancé (`node mon-script.js`) ou une commande déguisée peut passer sans être vu. L'état (go en attente) est perdu si le mod se recharge : dans ce cas il redemande.

## Le désactiver

- Installé depuis ce dépôt : `claude plugin disable garde-fou-go` (ou `uninstall` pour l'enlever), puis une nouvelle session. Demandé à Claude, il devra te demander Go (règle 6).
- Copié dans un dossier de mods : renomme ce dossier (par exemple `garde-fou-go.off`), puis ouvre une nouvelle session.
