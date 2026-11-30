# garde-fou-go

Mod Claude Code qui retient 3 actions à risque et te demande un **go** dans le chat avant chacune.

| # | Risque | Action retenue |
|---|---|---|
| 1 | 🔴 | Envoyer un message en ton nom (mail, SMS, WhatsApp, iMessage, Slack… tout outil MCP « send / reply / forward / schedule_message », et un message à une autre session Claude) |
| 2 | 🔴 | Supprimer des fichiers (`rm`, `del`, `Remove-Item`, `rmdir`, `git clean`…), aussi par Monitor, Desktop Commander ou le terminal de l'appli |
| 3 | 🔴 | Publier, déployer ou partager (`git push`, PR, `npm publish`, Vercel, Netlify, Render, Hostinger, outils MCP « deploy / publish / share / push_files ») |

Reconnues mais **pas retenues** depuis la 0.6.0 (elles passent sans go) : 4 Notion, 5 tuer un programme, 6 écrire dans les réglages de Claude. Pour en remettre une, ajoute son numéro à `ACTIONS_RETENUES` dans `hooks/classify.ts`.

Conséquence à connaître : sans la 6, Claude peut désactiver ce garde-fou (`claude plugin disable…`) sans te demander go.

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

- Une action retenue est refusée tout de suite. Le mod écrit lui-même dans la conversation ce qu'il a retenu (quoi, à qui, le contenu en une ligne), et Claude doit s'arrêter et te demander « go ».
- Ton « go » laisse passer ce même appel, une seule fois, dans les 10 minutes. Un autre message que « go » annule l'attente.
- Le « go » compte quand tu le tapes : dans l'appli de bureau, au terminal ou au téléphone (Remote Control). Un message d'une autre session, d'une tâche planifiée ou d'un script (`claude -p`) ne compte pas.
- Tant qu'une action attend, Claude ne peut pas piloter le clavier ou la souris (il pourrait taper « go » à ta place).
- `/garde-fou` : le bilan des 7 derniers jours et ce qui attend un go. La commande ouvre aussi le panneau **Garde-fou : historique** à côté du chat : chaque action retenue, la plus récente en haut, avec ce qu'elle est devenue (go et faite, refusée ensuite par Claude Code, laissée tomber, sans réponse, go trop tard). L'historique est gardé d'une session à l'autre (500 dernières actions). Taper `/garde-fou` n'annule pas une action en attente.
- Pourquoi plus de panneau Go / Annuler (0.3.x) : un crochet `tool.call` n'a que 10 secondes de temps à lui. Attendre un clic les dépassait, et chaque action retenue était refusée avec « timeout ».
- Aucun appel de modèle : le mod ne coûte rien.

## Limites

C'est un garde-fou, pas une cage : un script écrit puis lancé (`node mon-script.js`) ou une commande déguisée peut passer sans être vu. L'état (go en attente) est perdu si le mod se recharge : dans ce cas il redemande.

## Le désactiver

- Installé depuis ce dépôt : `claude plugin disable garde-fou-go` (ou `uninstall` pour l'enlever), puis une nouvelle session. Demandé à Claude, il devra te demander Go (règle 6).
- Copié dans un dossier de mods : renomme ce dossier (par exemple `garde-fou-go.off`), puis ouvre une nouvelle session.
