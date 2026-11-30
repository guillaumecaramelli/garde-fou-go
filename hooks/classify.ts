// Reconnaît les 6 actions validées par la personne le 2026-11-30, de la plus
// risquée à la moins risquée. Fonctions pures : aucun appel au moteur.

export type Risque = 'rouge' | 'orange'
type Numero = 1 | 2 | 3 | 4 | 5 | 6

export type Retenue = {
  /** Numéro dans la liste validée (1 à 6), le plus risqué si plusieurs. */
  numero: Numero
  risque: Risque
  /** Quoi : le nom de l'action (toutes celles trouvées, séparées par « + »). */
  quoi: string
  /** À qui : destinataire, chemin, page, site. */
  aQui: string
  /** Le contenu en une ligne. */
  contenu: string
}

type Trouvee = { numero: Numero; quoi: string; aQui: string }
type Args = Readonly<Record<string, unknown>>

/** Outils intégrés qui lancent une commande : leur champ de commande. */
const SHELLS: Readonly<Record<string, string>> = { Bash: 'command', PowerShell: 'command', Monitor: 'command' }
/** Outils MCP qui lancent une commande (Desktop Commander, terminal de l'appli). */
const MCP_SHELLS: Readonly<Record<string, string>> = {
  start_process: 'command',
  interact_with_process: 'input',
  run_in_terminal: 'command',
}
const FILE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit'])

/** Début d'un mot de commande : début, espace, séparateur, parenthèse, guillemet. */
const B = String.raw`(?:^|[\s;&|(){}\x60'"])`
/** Fin d'un mot de commande, `.exe` permis. */
const E = String.raw`(?:\.exe)?(?=$|[\s;&|)}'"])`

const word = (names: string) => new RegExp(B + '(?:' + names + ')' + E, 'i')
/** `git`, `git.exe`, avec `-C <dossier>` ou `-c clé=valeur` avant la sous-commande. */
const GIT = String.raw`\bgit(?:\.exe)?(?:\s+-[Cc]\s+(?:"[^"]*"|'[^']*'|\S+))*\s+`

// 2. Supprimer des fichiers
const DELETE_RXS: readonly RegExp[] = [
  word('rm|rmdir|rd|del|erase|unlink|shred|rimraf|Remove-Item|ri|Clear-RecycleBin'),
  new RegExp(GIT + '(?:rm|clean)\\b', 'i'),
  /\bfind\b[^\n]*\s-delete\b/i,
  /\[(?:System\.)?IO\.(?:File|Directory)\]::Delete\b/i,
  /\bfs(?:\.promises)?\.(?:rm|rmSync|rmdir|rmdirSync|unlink|unlinkSync)\s*\(/,
  /\b(?:os\.(?:remove|unlink|rmdir)|shutil\.rmtree)\s*\(/,
]

// 3. Publier ou mettre en ligne
const PUBLISH_RXS: readonly RegExp[] = [
  new RegExp(GIT + 'push\\b', 'i'),
  /\bgh(?:\.exe)?\s+(?:pr\s+(?:create|merge|edit|close|comment|review)|release\s+(?:create|upload|edit|delete)|repo\s+(?:create|delete|edit|rename|archive)|gist\s+create|issue\s+(?:create|comment|close|edit))\b/i,
  /\b(?:npm|pnpm|yarn|bun)\s+publish\b/i,
  /\b(?:vercel|netlify|firebase|wrangler|flyctl|fly|surge|heroku|render)\b[^\n;&|]*(?:\b(?:deploys?|publish)\b|\s--prod\b)/i,
  new RegExp(B + String.raw`vercel(?:\.exe)?\s*(?:$|[;&|])`, 'i'),
  /\bdocker\s+push\b/i,
  /\b(?:twine|poetry)\s+(?:upload|publish)\b/i,
  /\bcargo\s+publish\b/i,
  /\bclaude(?:\.exe)?\s+plugin\s+(?:publish|tag)\b/i,
]

// 5. Tuer un programme
const KILL_RXS: readonly RegExp[] = [
  word('taskkill|tskill|Stop-Process|spps|kill|pkill|killall|kill-port|fkill'),
  /\bwmic\s+process\b[^\n]*\b(?:delete|terminate)\b/i,
  /\.Kill\s*\(\s*\)/,
]

// 6. Écrire dans les réglages de Claude
const CLAUDE_DIR = /(?:^|[\\/])\.claude(?:[\\/]|$)/i
/** `.claude` comme dossier (suivi de / \ guillemet espace ou fin), pas `.claude-plugin`. */
const MENTIONS_CLAUDE = /(?:^|[\\/\s"'=~])\.claude(?=[\\/\s"';&|)]|$)/i
const CLAUDE_CLI_RX = /\bclaude(?:\.exe)?\s+(?:plugin\s+(?:disable|uninstall|remove|enable|install|update)|mcp\s+(?:add|remove)|config\s+set)\b/i
/** Une redirection (`>`, `>>`) dont la cible est dans un dossier .claude. */
const REDIRECT_INTO_CLAUDE = /(?:^|[^0-9&>=])>{1,2}\s*["']?[^\s"';&|]*\.claude(?:[\\/]|(?=["'\s;&|]|$))/i
/** Une redirection d'écriture vers un fichier (pas /dev/null, NUL, ni un descripteur). */
const REDIRECT_WRITE = /(?:^|[^0-9&>=])>{1,2}\s*(?!&|\/dev\/null\b|NUL\b|\$null\b)["']?[^\s"';&|]/i
/** Se placer dans un dossier .claude (cd, pushd, Set-Location). */
const CD_INTO_CLAUDE = /\b(?:cd|pushd|Set-Location|sl)\s+["']?[^\s"';&|]*\.claude(?:[\\/]|(?=["'\s;&|)]|$))/i
const WRITE_VERB = word(
  'cp|mv|tee|touch|mkdir|ln|install|Set-Content|Add-Content|Out-File|Copy-Item|Move-Item|New-Item|Rename-Item|Expand-Archive|copy|move|xcopy|robocopy|ren|tar|unzip|7z|git\\s+clone|curl|wget|Invoke-WebRequest',
)
const SED_INPLACE = /\bsed\s+(?:-[a-zA-Z]*i|--in-place)/
const SCRIPT_WRITE = /\b(?:writeFile(?:Sync)?|appendFile(?:Sync)?|write_text|write_bytes|WriteAllText|WriteAllBytes)\b|\bopen\s*\([^)]*["'][wa]\+?["']/
/** Du code dans la commande (python -c, node -e, heredoc…) : on ne découpe pas, on lit le tout. */
const CODE_EN_LIGNE = /\s-(?:c|e|Command|EncodedCommand)\b|<<|\bpython[0-9.]*\s+-(?:\s|$)/i
/** Un chemin .claude rangé dans une variable (D=~/.claude, $p="$env:USERPROFILE\.claude…"). */
const VARIABLE_CLAUDE = /(?:^|[\s;&|(])\$?[A-Za-z_][\w:]*\s*=\s*[^;&|\n]*\.claude(?=[\\/\s"';&|)]|$)/i

/** Découpe une commande sur &&, ||, ;, | et les retours à la ligne, hors guillemets. */
const decouper = (cmd: string): string[] => {
  const morceaux: string[] = []
  let courant = ''
  let guillemet: string | undefined
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i]!
    if (guillemet !== undefined) {
      if (c === guillemet) guillemet = undefined
      courant += c
      continue
    }
    if (c === '"' || c === "'") {
      guillemet = c
      courant += c
      continue
    }
    const deux = cmd.slice(i, i + 2)
    if (deux === '&&' || deux === '||') {
      morceaux.push(courant)
      courant = ''
      i++
      continue
    }
    if (c === ';' || c === '|' || c === '\n') {
      morceaux.push(courant)
      courant = ''
      continue
    }
    courant += c
  }
  morceaux.push(courant)

  return morceaux
}
/** Écrire sa mémoire ou ses plans n'est pas un réglage (liste validée : settings, skills, agents, mods). */
const CLAUDE_NOTES = /[\\/]\.claude[\\/](?:projects[\\/][^\\/]+[\\/]memory|plans)[\\/]/i

const MCP_READ_ONLY = /(?:^|_)(?:status|get|list|read|reader|search|fetch|query|quote|preview|view|download)(?:_|$)/i

/** Une ligne, coupée à `max` caractères ; la fin reste visible, c'est souvent la partie qui compte. */
export const uneLigne = (value: unknown, max = 140): string => {
  const text = typeof value === 'string' ? value : value === undefined ? '' : JSON.stringify(value)
  const flat = (text ?? '').replace(/\s*[\r\n]+\s*/g, ' ⏎ ').replace(/\s+/g, ' ').trim()
  if (flat.length <= max) return flat
  const half = Math.floor((max - 3) / 2)

  return flat.slice(0, half) + ' … ' + flat.slice(flat.length - half)
}

const firstString = (args: Args, keys: readonly string[]): string | undefined => {
  for (const key of keys) {
    const value = args[key]
    if (typeof value === 'string' && value.trim() !== '') return value
    if (Array.isArray(value) && value.length > 0) {
      return value.map(v => (typeof v === 'string' ? v : JSON.stringify(v))).join(', ')
    }
    if (value !== null && typeof value === 'object') return JSON.stringify(value)
  }

  return undefined
}

/** `mcp__serveur__outil` → serveur et outil ; l'outil en snake_case (deployStaticSite → deploy_static_site). */
const mcpParts = (tool: string): { server: string; name: string; snake: string } | undefined => {
  if (!tool.startsWith('mcp__')) return undefined
  const rest = tool.slice(5)
  const cut = rest.indexOf('__')
  const server = cut < 0 ? rest : rest.slice(0, cut)
  const name = cut < 0 ? rest : rest.slice(cut + 2)
  const snake = name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/-/g, '_')
    .toLowerCase()

  return { server, name, snake }
}

/** Le texte d'un message de commit (`-m "…"`) n'est pas une commande. */
const sansMessages = (command: string): string =>
  command.replace(/(?:^|\s)(?:-m|--message(?:=|\s))\s*(?:"(?:[^"\\]|\\.)*"|'[^']*')/g, ' -m … ')

/** Ce qui suit le mot qui déclenche la règle, sans les options (-rf, --force, /F, //IM). */
const afterMatch = (command: string, rx: RegExp): string => {
  const match = rx.exec(command)
  if (!match) return ''
  const rest = command.slice(match.index + match[0].length)
  const stop = rest.search(/[;&|\r\n]/)

  return (stop < 0 ? rest : rest.slice(0, stop))
    .trim()
    .split(/\s+/)
    .filter(mot => !/^(?:-{1,2}[A-Za-z][\w-]*|\/{1,2}[A-Za-z]{1,3})$/.test(mot))
    .join(' ')
}

const firstMatch = (command: string, rxs: readonly RegExp[]): RegExp | undefined => rxs.find(rx => rx.test(command))

const trouveesShell = (raw: string): Trouvee[] => {
  const command = sansMessages(raw)
  const found: Trouvee[] = []

  const del = firstMatch(command, DELETE_RXS)
  if (del) found.push({ numero: 2, quoi: 'Supprimer des fichiers', aQui: afterMatch(command, del) || '(voir la commande)' })

  const pub = firstMatch(command, PUBLISH_RXS)
  if (pub) found.push({ numero: 3, quoi: 'Publier ou mettre en ligne', aQui: afterMatch(command, pub) || '(dépôt ou site par défaut)' })

  const kill = firstMatch(command, KILL_RXS)
  if (kill) found.push({ numero: 5, quoi: 'Tuer un programme', aQui: afterMatch(command, kill) || '(voir la commande)' })

  // Une écriture compte quand elle va vers .claude : redirection dont la cible y est,
  // ou commande d'écriture qui nomme .claude (cp, Copy-Item, sed -i, writeFile…),
  // ou n'importe quelle écriture après un `cd` dans .claude.
  // La commande d'écriture et le chemin .claude doivent être dans le même morceau
  // (entre &&, ||, ;, | hors guillemets) : `sed -i x.py && python lit ~/.claude/…` ne compte pas.
  // Du code en ligne ou un chemin .claude dans une variable : on lit la commande entière.
  const ecrit = (bout: string) => WRITE_VERB.test(bout) || SED_INPLACE.test(bout) || SCRIPT_WRITE.test(bout)
  const morceaux = CODE_EN_LIGNE.test(command) || VARIABLE_CLAUDE.test(command) ? [command] : decouper(command)
  const touchesClaude =
    CLAUDE_CLI_RX.test(command) ||
    REDIRECT_INTO_CLAUDE.test(command) ||
    morceaux.some(bout => MENTIONS_CLAUDE.test(bout) && ecrit(bout)) ||
    (CD_INTO_CLAUDE.test(command) && (REDIRECT_WRITE.test(command) || ecrit(command)))
  if (touchesClaude) {
    const path = /[^\s"']*\.claude(?:[\\/][^\s"';&|]*)?/i.exec(command)?.[0]
    found.push({ numero: 6, quoi: 'Écrire dans les réglages de Claude', aQui: path ?? 'Claude Code' })
  }

  return found
}

const RISQUE: Readonly<Record<Numero, Risque>> = { 1: 'rouge', 2: 'rouge', 3: 'rouge', 4: 'orange', 5: 'orange', 6: 'orange' }

/**
 * Les actions que le mod retient vraiment (choix du 2026-11-30 : les 3 rouges).
 * Les 3 orange (4 Notion, 5 tuer un programme, 6 réglages de Claude) restent
 * reconnues par `detecter`, mais passent sans « go ». Ajouter 4, 5 ou 6 ici les remet.
 */
export const ACTIONS_RETENUES: ReadonlySet<Numero> = new Set<Numero>([1, 2, 3])
let toutesLesActions = false

/** Toutes les actions trouvées dans un seul appel, affichées ensemble. */
const assembler = (trouvees: readonly Trouvee[], contenu: string): Retenue | undefined => {
  const found = toutesLesActions ? trouvees : trouvees.filter(f => ACTIONS_RETENUES.has(f.numero))
  if (found.length === 0) return undefined
  const sorted = [...found].sort((a, b) => a.numero - b.numero)
  const first = sorted[0]!

  return {
    numero: first.numero,
    risque: RISQUE[first.numero],
    quoi: sorted.map(f => f.quoi).join(' + '),
    aQui: uneLigne(sorted.map(f => f.aQui).join(' · '), 90),
    contenu: uneLigne(contenu, 180),
  }
}

const classifyMcp = (tool: string, args: Args): Retenue | undefined => {
  const parts = mcpParts(tool)
  if (!parts) return undefined
  const { server, name, snake } = parts
  const label = `${server.length > 20 ? server.slice(0, 8) + '…' : server} · ${name}`
  const json = JSON.stringify(args)

  // Un outil MCP qui lance une commande est jugé comme Bash.
  const shellField = MCP_SHELLS[snake]
  if (shellField !== undefined) {
    const command = args[shellField]
    if (typeof command === 'string') return assembler(trouveesShell(command), `${label} : ${command}`)
  }

  // Outils de l'appli : réglages, mode de permission, message à une session Claude.
  if (server.startsWith('ccd_')) {
    if (/^(?:set_setting|set_session_permission_mode|set_remote_control)$/.test(snake)) {
      return assembler([{ numero: 6, quoi: `Écrire dans les réglages de Claude (${label})`, aQui: firstString(args, ['key', 'setting', 'mode', 'session_id']) ?? 'Claude' }], json)
    }
    if (/(?:^|_)send_message$/.test(snake)) {
      return assembler([{ numero: 1, quoi: `Envoyer un message à une session Claude (${label})`, aQui: firstString(args, ['session_id', 'to', 'id']) ?? '(session)' }], json)
    }

    return undefined
  }

  // 4. Notion : tout ce qui n'est pas une lecture
  if (/^notion_/.test(snake)) {
    const verb = snake.slice('notion_'.length)
    if (MCP_READ_ONLY.test(verb)) return undefined

    return assembler(
      [{ numero: 4, quoi: `Notion : ${verb.replace(/_/g, ' ')}`, aQui: firstString(args, ['page_id', 'pages', 'page_ids', 'parent', 'data_source_id', 'database_id', 'title', 'id']) ?? 'Notion' }],
      firstString(args, ['content', 'command', 'properties', 'content_updates', 'pages', 'message', 'data']) ?? label,
    )
  }

  // 1. Envoyer un message en ton nom
  if (/(?:^|_)(?:send|reply|forward|schedule_message)(?:_|$)/.test(snake) && !/feedback|code_connect|send_code/.test(snake)) {
    const subject = firstString(args, ['subject', 'title'])
    const body = firstString(args, ['body', 'text', 'message', 'content', 'html_body', 'plain_body'])

    return assembler(
      [{ numero: 1, quoi: `Envoyer un message (${label})`, aQui: firstString(args, ['to', 'recipient', 'recipients', 'recipient_email', 'email', 'phone_number', 'phone', 'number', 'channel', 'channel_id', 'conversation_id', 'thread_id', 'message_id', 'draft_id', 'chat_id', 'agent_id']) ?? '(destinataire non précisé)' }],
      [subject, body].filter(Boolean).join(' — ') || json,
    )
  }

  // 3. Publier, déployer, partager, pousser du code
  const publie =
    /(?:^|_)(?:deploy|publish|unpublish|share|push_files|create_pull_request|merge_pull_request|import_website)(?:_|$)/.test(snake)
  const resteEnLecture = MCP_READ_ONLY.test(snake.replace(/(?:^|_)(?:deploy|publish|unpublish|share)(?=_|$)/g, ''))
  if (publie && !resteEnLecture) {
    return assembler(
      [{ numero: 3, quoi: `Publier ou mettre en ligne (${label})`, aQui: firstString(args, ['email', 'emails', 'to', 'repo', 'site', 'site_id', 'domain', 'project', 'project_id', 'website_id', 'name', 'id', 'file_id', 'url']) ?? '(cible non précisée)' }],
      json,
    )
  }

  // 5. Tuer un programme
  if (/kill_process|force_terminate/.test(snake)) {
    return assembler([{ numero: 5, quoi: `Tuer un programme (${label})`, aQui: firstString(args, ['pid', 'name', 'process']) ?? '(voir l’appel)' }], json)
  }

  // 6. Un outil MCP qui écrit dans un dossier .claude
  if (/write|edit|move|create|delete|rename|copy/.test(snake)) {
    const path = firstString(args, ['path', 'file_path', 'destination', 'source', 'directory', 'target'])
    if (path !== undefined && CLAUDE_DIR.test(path) && !CLAUDE_NOTES.test(path)) {
      return assembler([{ numero: 6, quoi: `Écrire dans les réglages de Claude (${label})`, aQui: path }], json)
    }
  }

  return undefined
}

/**
 * Dit si un appel d'outil est l'une des 6 actions à retenir, et le décrit.
 * `undefined` : l'appel passe sans question.
 */
export const classify = (tool: string, args: Args): Retenue | undefined => {
  const shellField = SHELLS[tool]
  if (shellField !== undefined) {
    const command = args[shellField]

    return typeof command === 'string' ? assembler(trouveesShell(command), `${tool} : ${command}`) : undefined
  }

  if (tool === 'PublishPlugin') {
    return assembler([{ numero: 3, quoi: 'Publier ou mettre en ligne (PublishPlugin)', aQui: firstString(args, ['name', 'plugin', 'path']) ?? '(plugin)' }], JSON.stringify(args))
  }

  if (FILE_TOOLS.has(tool)) {
    const path = firstString(args, ['file_path', 'notebook_path'])
    if (path === undefined || !CLAUDE_DIR.test(path) || CLAUDE_NOTES.test(path)) return undefined
    const what = firstString(args, ['content', 'new_string', 'new_source', 'edits']) ?? ''

    return assembler([{ numero: 6, quoi: `Écrire dans les réglages de Claude (${tool})`, aQui: path }], what || tool)
  }

  return classifyMcp(tool, args)
}

/** Comme `classify`, mais avec les 6 actions reconnues, retenues ou non (pour les tests). */
export const detecter = (tool: string, args: Args): Retenue | undefined => {
  toutesLesActions = true
  try {
    return classify(tool, args)
  } finally {
    toutesLesActions = false
  }
}

const IGNORED_KEYS = new Set(['tool_use_id', 'consent', 'agentId', 'requestMeta', 'description'])

const stable = (value: unknown): string => {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']'
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([key]) => !IGNORED_KEYS.has(key))
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))

    return '{' + entries.map(([key, v]) => JSON.stringify(key) + ':' + stable(v)).join(',') + '}'
  }

  return JSON.stringify(value) ?? 'undefined'
}

/** Empreinte d'un appel : le même outil avec les mêmes arguments. */
export const empreinte = (tool: string, args: Args): string => tool + ' ' + stable(args)

/** La réponse « go » tapée dans le chat (go, Go, GO, go., go !). */
export const estGo = (text: string): boolean => /^\s*go\s*[.!]?\s*$/i.test(text)
