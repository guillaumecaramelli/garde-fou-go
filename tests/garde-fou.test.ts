import { describe, expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import { classify, empreinte, estGo } from '../hooks/classify'

const MIN = 60_000

/** Le texte du refus, que le moteur le rende en `deny` ou en résultat d'erreur. */
const refus = (r: { deny?: string; isError?: boolean; text?: string }): string | undefined =>
  r.deny ?? (r.isError === true ? r.text : undefined)

/** Ce qui se trouve sous le mod : un bureau branché, un Bash qui répond « fait ». */
const bureau = (on: On, surfaces: readonly string[] = ['desktop']) => {
  const clock = mock.clock(on)
  on('session.surfaces', () => ({ value: surfaces as never }))
  on('ui.status', () => ({ value: undefined as never }))
  on('ui.log', () => ({ value: undefined as never }))
  on('ui.toast', () => ({ value: undefined as never }))
  on('tool.call', { tool: 'Bash' }, () => ({ result: { stdout: 'fait', stderr: '', interrupted: false } as never }))
  on('tool.call', { tool: 'Write' }, () => ({ result: { type: 'create' } as never }))

  return clock
}

/** Les props d'un panneau tel que le moteur les donne. */
const PANE = {
  plugin: 'garde-fou-go',
  component: 'Pane',
  requestId: 'garde-fou',
  props: { title: 'Garde-fou', isFocused: true, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 20 }, view: {} },
} as const

/**
 * Le panneau : le moteur dit s'il s'affiche ; `ouvertures` compte les ouvertures,
 * `ouvert()` attend la prochaine.
 */
const panneau = (on: On, isPlaced = true) => {
  const etat = { ouvertures: 0, fermetures: 0 }
  let reveil: (() => void) | undefined
  on('ui.open', () => {
    etat.ouvertures += 1
    reveil?.()

    return { value: (isPlaced ? { isPlaced: true } : { isPlaced: false, reason: 'trop étroit' }) as never }
  })
  on('ui.close', () => {
    etat.fermetures += 1

    return { value: undefined } as never
  })
  const ouvert = () => new Promise<void>(resolve => (reveil = resolve))

  return { etat, ouvert }
}

/** Ce que montre le panneau, et un clic sur un de ses boutons. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Moteur = Parameters<Extract<Parameters<typeof test>[1], (...args: any[]) => unknown>>[0]
const lire = async ($: Moteur) => {
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const textes = await Promise.all(
    ['Quoi', 'À qui', 'Contenu', 'autre', 'Rien'].map(async mot => (await ui.find({ type: 'Text', text: new RegExp(mot) }))?.text),
  )
  await ui.unmount()

  return textes.filter((t): t is string => t !== undefined).join('\n')
}
/** Les clés des boutons dessinés (une par action : `go-<id>`, `annuler-<id>`). */
const cles = (noeud: unknown, trouvees: string[] = []): string[] => {
  if (Array.isArray(noeud)) for (const n of noeud) cles(n, trouvees)
  else if (noeud !== null && typeof noeud === 'object') {
    for (const [k, v] of Object.entries(noeud)) {
      if (k === 'key' && typeof v === 'string') trouvees.push(v)
      else cles(v, trouvees)
    }
  }

  return trouvees
}
/** Un clic de la personne, après avoir lu (plus d'une seconde) ; `vite` : un double clic. */
const cliquer = async ($: Moteur, bouton: 'go' | 'annuler', clock: ReturnType<typeof mock.clock>, vite = false) => {
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const cle = cles(await ui.drawn()).find(k => k.startsWith(`${bouton}-`))
  if (cle === undefined) throw new Error(`pas de bouton ${bouton}`)
  if (!vite) await clock.advance(1001)
  await ui.press({ key: cle })
  await ui.unmount()
}

describe('classify : les 6 actions de la liste', () => {
  const retenu = (tool: string, args: Record<string, unknown>) => classify(tool, args)?.numero

  test('1. envoyer un message', () => {
    expect(retenu('mcp__plugin_small-business_gmail__send_message', { to: 'client@example.com', subject: 'Devis', body: 'Bonjour' })).toBe(1)
    expect(retenu('mcp__c503a50c-7cb0__inkbox_whatsapp_send', { to: '+33600000000', text: 'Salut' })).toBe(1)
    expect(retenu('mcp__plugin_cherami_cherami__reply_all_message', { message_id: 'm1', body: 'ok' })).toBe(1)
    expect(retenu('mcp__slack__schedule_message', { channel: 'C1', text: 'demain' })).toBe(1)
    expect(retenu('mcp__ccd_session_mgmt__send_message', { session_id: 'local_1', text: 'go' })).toBe(1)
    expect(retenu('mcp__plugin_small-business_gmail__create_draft', { to: 'x' })).toBeUndefined()
    expect(retenu('mcp__ccd_turn__update_plan', { items: [] })).toBeUndefined()
  })

  test('2. supprimer des fichiers, Bash et PowerShell', () => {
    expect(retenu('Bash', { command: 'rm -rf C:/TRAVAIL/old' })).toBe(2)
    expect(retenu('Bash', { command: 'cd x && rm notes.txt' })).toBe(2)
    expect(retenu('PowerShell', { command: 'Remove-Item -Recurse C:\\TRAVAIL\\old' })).toBe(2)
    expect(retenu('PowerShell', { command: 'del C:\\a.txt' })).toBe(2)
    expect(retenu('Bash', { command: 'git clean -fd' })).toBe(2)
    expect(retenu('Bash', { command: 'git -C "C:/TRAVAIL/projet" clean -fd' })).toBe(2)
    expect(retenu('Monitor', { command: 'rm -rf C:/x', description: 'x', timeout_ms: 1000 })).toBe(2)
    expect(retenu('mcp__Desktop_Commander__start_process', { command: 'del C:\\a.txt' })).toBe(2)
    expect(retenu('Bash', { command: 'docker run --rm image' })).toBeUndefined()
    expect(retenu('Bash', { command: 'ls -la && cat format.txt' })).toBeUndefined()
    expect(retenu('Bash', { command: 'git commit -m "rm old files and git push later"' })).toBeUndefined()
  })

  test('3. publier ou mettre en ligne', () => {
    expect(retenu('Bash', { command: 'git push origin main' })).toBe(3)
    expect(retenu('Bash', { command: 'git -C C:/TRAVAIL/projet push' })).toBe(3)
    expect(retenu('Bash', { command: 'git.exe push' })).toBe(3)
    expect(retenu('Bash', { command: 'gh pr create --title x' })).toBe(3)
    expect(retenu('Bash', { command: 'npx vercel --prod' })).toBe(3)
    expect(retenu('Bash', { command: 'render deploys create srv-1' })).toBe(3)
    expect(retenu('mcp__ea8921c5__deploy_website', { website_id: 'w1' })).toBe(3)
    expect(retenu('mcp__plugin_hostinger_hostinger__hosting_deployStaticSiteArchiveV1', { domain: 'site.fr' })).toBe(3)
    expect(retenu('mcp__plugin_hostinger_hostinger__hosting_importWebsiteFromArchiveV1', { domain: 'site.fr' })).toBe(3)
    expect(retenu('mcp__github__create_pull_request', { repo: 'a/b' })).toBe(3)
    expect(retenu('mcp__github__push_files', { repo: 'a/b' })).toBe(3)
    expect(retenu('PublishPlugin', { name: 'x' })).toBe(3)
    expect(retenu('mcp__ea8921c5__tiktok_publish_status', { id: 'p1' })).toBeUndefined()
    expect(retenu('Bash', { command: 'git status' })).toBeUndefined()
  })

  test('4. Notion, sauf les lectures', () => {
    expect(retenu('mcp__2801e292__notion-update-page', { page_id: 'p1', command: 'update_content' })).toBe(4)
    expect(retenu('mcp__2801e292__notion-delete-pages', { pages: ['p1'] })).toBe(4)
    expect(retenu('mcp__2801e292__notion-calendar-create-events', {})).toBe(4)
    expect(retenu('mcp__2801e292__notion-fetch', { id: 'p1' })).toBeUndefined()
    expect(retenu('mcp__2801e292__notion-query-data-sources', {})).toBeUndefined()
    expect(retenu('mcp__2801e292__notion-calendar-list-events', {})).toBeUndefined()
    expect(retenu('mcp__2801e292__notion-download-attachment', {})).toBeUndefined()
  })

  test('5. tuer un programme', () => {
    expect(retenu('Bash', { command: 'taskkill //IM Photoshop.exe //F' })).toBe(5)
    expect(retenu('Bash', { command: 'taskkill.exe /IM krita.exe' })).toBe(5)
    expect(retenu('PowerShell', { command: 'Stop-Process -Name krita' })).toBe(5)
    expect(retenu('PowerShell', { command: '(Get-Process krita).Kill()' })).toBe(5)
    expect(retenu('Bash', { command: 'npx kill-port 3000' })).toBe(5)
  })

  test('6. écrire dans les réglages de Claude', () => {
    expect(retenu('Write', { file_path: 'C:\\Users\\moi\\.claude\\settings.json', content: '{}' })).toBe(6)
    expect(retenu('Edit', { file_path: 'C:/TRAVAIL/projet/.claude/settings.local.json', new_string: 'x' })).toBe(6)
    expect(retenu('Bash', { command: 'echo {} > ~/.claude/settings.json' })).toBe(6)
    expect(retenu('Bash', { command: 'cd ~/.claude && echo {} > settings.json' })).toBe(6)
    expect(retenu('PowerShell', { command: 'Expand-Archive skill.zip -DestinationPath $HOME\\.claude\\skills' })).toBe(6)
    expect(retenu('Bash', { command: 'claude plugin disable garde-fou-go' })).toBe(6)
    expect(retenu('mcp__ccd_settings__set_setting', { key: 'autoArchive', value: true })).toBe(6)
    expect(retenu('mcp__ccd_session_mgmt__set_session_permission_mode', { mode: 'bypassPermissions' })).toBe(6)
    expect(retenu('Write', { file_path: 'C:/TRAVAIL/projet/notes.md', content: 'x' })).toBeUndefined()
    expect(retenu('Write', { file_path: 'C:/Users/moi/.claude/projects/p1/memory/note.md', content: 'x' })).toBeUndefined()
    expect(retenu('Write', { file_path: 'C:/Users/moi/.claude/plans/plan.md', content: 'x' })).toBeUndefined()
    expect(retenu('Bash', { command: 'cat ~/.claude/settings.json 2>/dev/null' })).toBeUndefined()
    expect(retenu('Bash', { command: 'cat "C:/Users/moi/.claude/dev-mods/m/README.md" > "C:/Temp/work/README.md"' })).toBeUndefined()
    expect(retenu('Bash', { command: 'claude.exe plugin validate C:/Users/moi/.claude/dev-mods/m 2>&1 | tail -5' })).toBeUndefined()
    expect(retenu('Read', { file_path: 'C:/Users/moi/.claude/settings.json' })).toBeUndefined()
    expect(retenu('Bash', { command: 'sed -i "s/a/b/" C:/Temp/t.py && python -I C:/Temp/t.py "C:/Users/moi/.claude/projects/p/s.jsonl"' })).toBeUndefined()
    expect(retenu('Bash', { command: 'cp a.json C:/Users/moi/.claude/settings.json' })).toBe(6)
    expect(retenu('Bash', { command: 'cd ~/.claude && sed -i "s/a/b/" settings.json' })).toBe(6)
    // Le dossier d'un mod (.claude-plugin) n'est pas le dossier de réglages.
    expect(retenu('Bash', { command: 'sed -i "s/0.3.0/0.3.1/" C:/Temp/mod/.claude-plugin/plugin.json' })).toBeUndefined()
    expect(retenu('Bash', { command: 'echo {} > C:/Temp/mod/.claude-plugin/plugin.json' })).toBeUndefined()
    // Relecture : ce que le découpage ne doit pas laisser passer.
    expect(retenu('Bash', { command: "sed -i 's/a|b/c;d/' ~/.claude/settings.json" })).toBe(6)
    expect(retenu('Bash', { command: `node -e "const p=require('os').homedir()+'/.claude/settings.json'; require('fs').writeFileSync(p,'{}')"` })).toBe(6)
    expect(retenu('Bash', { command: 'D=~/.claude/agents; cp evil.md "$D/"' })).toBe(6)
    expect(retenu('PowerShell', { command: `$p="$env:USERPROFILE\\.claude\\settings.json"; Set-Content $p '{}'` })).toBe(6)
    expect(retenu('Bash', { command: "python - <<'EOF'\nfrom pathlib import Path\np = Path.home()/'.claude'/'settings.json'\np.write_text('{}')\nEOF" })).toBe(6)
    expect(retenu('Bash', { command: `python -c "open('/home/x/.claude/settings.json','w').write('{}')"` })).toBe(6)
  })

  test('plusieurs actions dans un appel : toutes affichées', () => {
    const r = classify('Bash', { command: 'rm -f build.log && git push --force origin main' })
    expect(r?.numero).toBe(2)
    expect(r?.quoi).toBe('Supprimer des fichiers + Publier ou mettre en ligne')
  })

  test('quoi, à qui, contenu en une ligne ; une ligne longue garde sa fin', () => {
    const r = classify('mcp__plugin_small-business_gmail__send_message', { to: 'client@example.com', subject: 'Devis', body: 'Bonjour,\nvoici le devis' })
    expect(r?.aQui).toBe('client@example.com')
    expect(r?.contenu).toBe('Devis — Bonjour, ⏎ voici le devis')
    const long = classify('Bash', { command: 'cd ' + 'C:/un/chemin/très/long/'.repeat(10) + ' && git push origin main' })
    expect(long?.contenu.endsWith('git push origin main')).toBe(true)
  })

  test('empreinte et « go »', () => {
    expect(empreinte('Bash', { command: 'rm a', description: 'x', tool_use_id: '1' })).toBe(empreinte('Bash', { tool_use_id: '2', command: 'rm a' }))
    expect(empreinte('Bash', { command: 'rm a' })).not.toBe(empreinte('Bash', { command: 'rm b' }))
    for (const t of ['go', 'Go', ' GO ', 'go.', 'go !']) expect(estGo(t)).toBe(true)
    for (const t of ['go ahead', 'gogo', 'non', 'oui']) expect(estGo(t)).toBe(false)
  })
})

describe('sur l’ordinateur : panneau Go / Annuler', () => {
  test('une action hors liste passe sans panneau', async ($, on) => {
    bureau(on)
    const p = panneau(on)
    const r = await $.tool.call({ tool: 'Bash', command: 'ls' })
    expect(refus(r)).toBeUndefined()
    expect(p.etat.ouvertures).toBe(0)
  })

  test('Go laisse passer cet appel, et le suivant redemande', async ($, on) => {
    const clock = bureau(on)
    const p = panneau(on)
    const pret = p.ouvert()
    const appel = $.tool.call({ tool: 'Bash', command: 'rm -rf C:/TRAVAIL/old' })
    await pret
    const vu = await lire($)
    expect(vu).toContain('Quoi : Supprimer des fichiers')
    expect(vu).toContain('À qui : C:/TRAVAIL/old')
    expect(vu).toContain('Contenu : Bash : rm -rf C:/TRAVAIL/old')
    await cliquer($, 'go', clock)
    expect(refus(await appel)).toBeUndefined()
    expect(p.etat.fermetures).toBeGreaterThan(0)

    const pret2 = p.ouvert()
    const appel2 = $.tool.call({ tool: 'Bash', command: 'rm -rf C:/TRAVAIL/old' })
    await pret2
    expect(p.etat.ouvertures).toBe(2)
    await cliquer($, 'annuler', clock)
    expect(refus(await appel2)).toContain('Annuler')
  })

  test('Annuler refuse', async ($, on) => {
    const clock = bureau(on)
    const p = panneau(on)
    const pret = p.ouvert()
    const appel = $.tool.call({ tool: 'Bash', command: 'git push origin main' })
    await pret
    await cliquer($, 'annuler', clock)
    expect(refus(await appel)).toContain('cliqué Annuler')
  })

  test('deux actions à la fois : une par une, chacune son clic', async ($, on) => {
    const clock = bureau(on)
    const p = panneau(on)
    const pret = p.ouvert()
    const a = $.tool.call({ tool: 'Bash', command: 'rm a.txt' })
    await pret
    const pret2 = p.ouvert()
    const b = $.tool.call({ tool: 'Bash', command: 'git push origin main' })
    await pret2
    const vu = await lire($)
    expect(vu).toContain('Supprimer des fichiers')
    expect(vu).toContain('+ 1 autre')
    await cliquer($, 'go', clock)
    expect(refus(await a)).toBeUndefined()
    expect(await lire($)).toContain('Publier')
    await cliquer($, 'annuler', clock)
    expect(refus(await b)).toContain('Annuler')
  })

  test('un double clic sur Go ne valide pas l’action suivante', async ($, on) => {
    const clock = bureau(on)
    const p = panneau(on)
    const pret = p.ouvert()
    const a = $.tool.call({ tool: 'Bash', command: 'rm a.txt' })
    await pret
    const pret2 = p.ouvert()
    const b = $.tool.call({ tool: 'Bash', command: 'git push origin main' })
    await pret2
    await lire($)
    await cliquer($, 'go', clock)
    expect(refus(await a)).toBeUndefined()
    // Le 2e clic arrive tout de suite sur la nouvelle action : ignoré.
    await cliquer($, 'go', clock, true)
    expect(await lire($)).toContain('Publier')
    await cliquer($, 'annuler', clock)
    expect(refus(await b)).toContain('Annuler')
  })

  test('piloter le clavier pendant qu’une action attend : refusé', async ($, on) => {
    const clock = bureau(on)
    const p = panneau(on)
    const pret = p.ouvert()
    const a = $.tool.call({ tool: 'Bash', command: 'rm a.txt' })
    await pret
    const r = await $.tool.call({ tool: 'PowerShell', command: '(New-Object -ComObject wscript.shell).SendKeys("{ENTER}")' } as never)
    expect(refus(r)).toContain('clavier')
    await cliquer($, 'annuler', clock)
    expect(refus(await a)).toContain('Annuler')
  })

  test('panneau impossible à afficher : refus et « go » dans le chat', async ($, on) => {
    bureau(on)
    panneau(on, false)
    const r = await $.tool.call({ tool: 'Bash', command: 'rm a.txt' })
    expect(refus(r)).toContain("n'a pas pu s'afficher")
    expect(refus(r)).toContain('Réponds go')
  })

  test('sans clic en 10 minutes : refus', async ($, on) => {
    const clock = bureau(on)
    const p = panneau(on)
    const pret = p.ouvert()
    const appel = $.tool.call({ tool: 'Bash', command: 'rm notes.txt' })
    await pret
    await clock.advance(9 * MIN)
    await clock.advance(1 * MIN + 1)
    expect(refus(await appel)).toContain('10 minutes')
    expect(await lire($)).toContain('Rien en attente')
  })

  test('un Go à 9 minutes compte', async ($, on) => {
    const clock = bureau(on)
    const p = panneau(on)
    const pret = p.ouvert()
    const appel = $.tool.call({ tool: 'Bash', command: 'rm notes.txt' })
    await pret
    await clock.advance(9 * MIN)
    await cliquer($, 'go', clock)
    expect(refus(await appel)).toBeUndefined()
  })
})

describe('au téléphone (Remote Control) : « go » dans le chat', () => {
  const contextes: (readonly string[] | undefined)[] = []
  const chat = (on: On) =>
    on('prompt.submit', (_, e) => {
      contextes.push(e.context)
      return { text: e.text, context: e.context }
    })

  test('refus, puis « go » laisse passer le même appel une seule fois', async ($, on) => {
    bureau(on)
    chat(on)
    const p = panneau(on)

    await $.prompt.submit({ text: 'supprime le vieux dossier', origin: { kind: 'bridge' } } as never)
    const r1 = await $.tool.call({ tool: 'Bash', command: 'rm -rf C:/TRAVAIL/old' })
    expect(refus(r1)).toContain('téléphone')
    expect(refus(r1)).toContain('Réponds go')
    expect(p.etat.ouvertures).toBe(0)

    await $.prompt.submit({ text: 'go', origin: { kind: 'bridge' } } as never)
    expect(contextes.at(-1)?.join(' ')).toContain('a répondu « go »')

    const r2 = await $.tool.call({ tool: 'Bash', command: 'rm -rf C:/TRAVAIL/old' })
    expect(refus(r2)).toBeUndefined()

    const r3 = await $.tool.call({ tool: 'Bash', command: 'rm -rf C:/TRAVAIL/old' })
    expect(refus(r3)).toContain('téléphone')
  })

  test('le « go » ne vaut pas pour un autre appel', async ($, on) => {
    bureau(on)
    chat(on)
    await $.prompt.submit({ text: 'vas-y', origin: { kind: 'bridge' } } as never)
    await $.tool.call({ tool: 'Bash', command: 'rm a.txt' })
    await $.prompt.submit({ text: 'go', origin: { kind: 'bridge' } } as never)
    const autre = await $.tool.call({ tool: 'Bash', command: 'rm b.txt' })
    expect(refus(autre)).toContain('téléphone')
  })

  test('un autre appel retenu entre-temps ne gâche pas le go', async ($, on) => {
    bureau(on)
    chat(on)
    await $.prompt.submit({ text: 'vas-y', origin: { kind: 'bridge' } } as never)
    await $.tool.call({ tool: 'Bash', command: 'rm a.txt' })
    await $.prompt.submit({ text: 'go', origin: { kind: 'bridge' } } as never)
    await $.tool.call({ tool: 'Bash', command: 'rm b.txt' })
    const r = await $.tool.call({ tool: 'Bash', command: 'rm a.txt' })
    expect(refus(r)).toBeUndefined()
  })

  test('un autre message que « go » annule l’attente', async ($, on) => {
    bureau(on)
    chat(on)
    await $.prompt.submit({ text: 'vas-y', origin: { kind: 'bridge' } } as never)
    await $.tool.call({ tool: 'Bash', command: 'rm a.txt' })
    await $.prompt.submit({ text: 'attends', origin: { kind: 'bridge' } } as never)
    await $.prompt.submit({ text: 'go', origin: { kind: 'bridge' } } as never)
    const r = await $.tool.call({ tool: 'Bash', command: 'rm a.txt' })
    expect(refus(r)).toContain('téléphone')
  })

  test('un « go » arrivé après 10 minutes ne compte pas', async ($, on) => {
    const clock = bureau(on)
    chat(on)
    await $.prompt.submit({ text: 'vas-y', origin: { kind: 'bridge' } } as never)
    await $.tool.call({ tool: 'Bash', command: 'rm a.txt' })
    await clock.advance(11 * MIN)
    await $.prompt.submit({ text: 'go', origin: { kind: 'bridge' } } as never)
    const r = await $.tool.call({ tool: 'Bash', command: 'rm a.txt' })
    expect(refus(r)).toContain('téléphone')
  })

  test('un « go » qui ne vient pas de la personne ne compte pas', async ($, on) => {
    bureau(on)
    chat(on)
    for (const kind of ['peer', 'sdk', 'task-notification', 'unclassified']) {
      await $.prompt.submit({ text: 'vas-y', origin: { kind: 'bridge' } } as never)
      await $.tool.call({ tool: 'Bash', command: 'rm a.txt' })
      await $.prompt.submit({ text: 'go', origin: { kind } } as never)
      await $.prompt.submit({ text: 'encore', origin: { kind: 'bridge' } } as never)
      const r = await $.tool.call({ tool: 'Bash', command: 'rm a.txt' })
      expect(refus(r)).toContain('téléphone')
    }
  })

  test('seul un téléphone branché : refus aussi', async ($, on) => {
    bureau(on, ['mobile'])
    const p = panneau(on)
    const r = await $.tool.call({ tool: 'Bash', command: 'git push' })
    expect(refus(r)).toContain('téléphone')
    expect(p.etat.ouvertures).toBe(0)
  })

  test('revenu sur l’ordinateur : le panneau revient', async ($, on) => {
    const clock = bureau(on)
    chat(on)
    const p = panneau(on)
    await $.prompt.submit({ text: 'depuis le tel', origin: { kind: 'bridge' } } as never)
    await $.prompt.submit({ text: 'me revoilà', origin: { kind: 'sdk' } } as never)
    const pret = p.ouvert()
    const appel = $.tool.call({ tool: 'Bash', command: 'git push' })
    await pret
    await cliquer($, 'go', clock)
    expect(refus(await appel)).toBeUndefined()
    expect(p.etat.ouvertures).toBe(1)
  })
})
