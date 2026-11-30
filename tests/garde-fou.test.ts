import { describe, expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import { classify, detecter, empreinte, estGo } from '../hooks/classify'

const MIN = 60_000

/** Le texte du refus, que le moteur le rende en `deny` ou en résultat d'erreur. */
const refus = (r: { deny?: string; isError?: boolean; text?: string }): string | undefined =>
  r.deny ?? (r.isError === true ? r.text : undefined)

/**
 * Ce qui se trouve sous le mod : des écrans branchés (le bureau par défaut), un Bash
 * qui répond « fait », et le chat qui garde le contexte ajouté par le mod.
 */
const contextes: (readonly string[] | undefined)[] = []
const bureau = (on: On, surfaces: readonly string[] = ['desktop'], store?: Record<string, unknown>) => {
  const clock = mock.clock(on)
  mock.store(on, store)
  on('session.surfaces', () => ({ value: surfaces as never }))
  on('ui.status', () => ({ value: undefined as never }))
  on('ui.log', () => ({ value: undefined as never }))
  on('ui.toast', () => ({ value: undefined as never }))
  on('tool.call', { tool: 'Bash' }, () => ({ result: { stdout: 'fait', stderr: '', interrupted: false } as never }))
  on('tool.call', { tool: 'Write' }, () => ({ result: { type: 'create' } as never }))
  on('prompt.submit', (_, e) => {
    contextes.push(e.context)
    return { text: e.text, context: e.context }
  })

  return clock
}

/** Aucun panneau ne doit s'ouvrir : `ouvertures` les compte. */
const panneau = (on: On) => {
  const etat = { ouvertures: 0 }
  on('ui.open', () => {
    etat.ouvertures += 1
    return { value: { isPlaced: true } as never }
  })

  return etat
}

/** Un message tapé par la personne. */
const ecrire = ($: { prompt: { submit: (e: never) => Promise<unknown> } }, text: string, kind = 'sdk') =>
  $.prompt.submit({ text, origin: { kind } } as never)

describe('classify : les 6 actions de la liste', () => {
  const retenu = (tool: string, args: Record<string, unknown>) => detecter(tool, args)?.numero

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

  test('seules les 3 actions rouges sont retenues ; les orange passent sans go', () => {
    expect(classify('Bash', { command: 'rm notes.txt' })?.numero).toBe(2)
    expect(classify('Bash', { command: 'git push origin main' })?.numero).toBe(3)
    expect(classify('mcp__plugin_small-business_gmail__send_message', { to: 'a@example.com', body: 'x' })?.numero).toBe(1)
    expect(classify('mcp__2801e292__notion-update-page', { page_id: 'p1' })).toBeUndefined()
    expect(classify('PowerShell', { command: 'Stop-Process -Name krita' })).toBeUndefined()
    expect(classify('Write', { file_path: 'C:\\Users\\moi\\.claude\\settings.json', content: '{}' })).toBeUndefined()
    // Une commande qui mêle une rouge et une orange : seule la rouge est montrée.
    expect(classify('Bash', { command: 'taskkill //IM krita.exe && rm a.txt' })?.quoi).toBe('Supprimer des fichiers')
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


describe('« go » dans le chat', () => {
  test('une action hors liste passe sans rien demander', async ($, on) => {
    bureau(on)
    const r = await $.tool.call({ tool: 'Bash', command: 'ls' })
    expect(refus(r)).toBeUndefined()
  })

  test('une action retenue est refusée tout de suite, sans panneau ni attente', async ($, on) => {
    bureau(on)
    const p = panneau(on)
    // Aucune avance d'horloge : le crochet répond sans attendre (0.3.x attendait un clic et dépassait ses 10 s).
    const r = await $.tool.call({ tool: 'Bash', command: 'rm -rf C:/TRAVAIL/old' })
    expect(refus(r)).toContain('Réponds go')
    expect(refus(r)).toContain('Quoi : Supprimer des fichiers')
    expect(refus(r)).toContain('À qui : C:/TRAVAIL/old')
    expect(p.ouvertures).toBe(0)
  })

  test('écrire dans .claude (action orange) passe sans go', async ($, on) => {
    bureau(on)
    const args = { tool: 'Write', file_path: 'C:\\Users\\moi\\.claude\\test.txt', content: 'x' } as never
    expect(refus(await $.tool.call(args))).toBeUndefined()
  })

  test('appli de bureau : go laisse passer le même appel une seule fois', async ($, on) => {
    bureau(on)
    const r1 = await $.tool.call({ tool: 'Bash', command: 'rm -rf C:/TRAVAIL/old' })
    expect(refus(r1)).toContain('Réponds go')

    await ecrire($, 'go')
    expect(contextes.at(-1)?.join(' ')).toContain('a répondu « go »')

    expect(refus(await $.tool.call({ tool: 'Bash', command: 'rm -rf C:/TRAVAIL/old' }))).toBeUndefined()
    expect(refus(await $.tool.call({ tool: 'Bash', command: 'rm -rf C:/TRAVAIL/old' }))).toContain('Réponds go')
  })

  test('terminal et téléphone : go compte aussi', async ($, on) => {
    bureau(on, ['terminal'])
    for (const kind of ['composer', 'bridge']) {
      await $.tool.call({ tool: 'Bash', command: 'git push origin main' })
      await ecrire($, 'go', kind)
      expect(refus(await $.tool.call({ tool: 'Bash', command: 'git push origin main' }))).toBeUndefined()
    }
  })

  test('le « go » ne vaut pas pour un autre appel', async ($, on) => {
    bureau(on)
    await $.tool.call({ tool: 'Bash', command: 'rm a.txt' })
    await ecrire($, 'go')
    expect(refus(await $.tool.call({ tool: 'Bash', command: 'rm b.txt' }))).toContain('Réponds go')
  })

  test('un autre appel retenu entre-temps ne gâche pas le go', async ($, on) => {
    bureau(on)
    await $.tool.call({ tool: 'Bash', command: 'rm a.txt' })
    await ecrire($, 'go')
    await $.tool.call({ tool: 'Bash', command: 'rm b.txt' })
    expect(refus(await $.tool.call({ tool: 'Bash', command: 'rm a.txt' }))).toBeUndefined()
  })

  test('un autre message que « go » annule l’attente', async ($, on) => {
    bureau(on)
    await $.tool.call({ tool: 'Bash', command: 'rm a.txt' })
    await ecrire($, 'attends')
    await ecrire($, 'go')
    expect(refus(await $.tool.call({ tool: 'Bash', command: 'rm a.txt' }))).toContain('Réponds go')
  })

  test('un « go » arrivé après 10 minutes ne compte pas', async ($, on) => {
    const clock = bureau(on)
    await $.tool.call({ tool: 'Bash', command: 'rm a.txt' })
    await clock.advance(11 * MIN)
    await ecrire($, 'go')
    expect(refus(await $.tool.call({ tool: 'Bash', command: 'rm a.txt' }))).toContain('Réponds go')
  })

  test('un « go » à 9 minutes compte', async ($, on) => {
    const clock = bureau(on)
    await $.tool.call({ tool: 'Bash', command: 'rm a.txt' })
    await clock.advance(9 * MIN)
    await ecrire($, 'go')
    expect(refus(await $.tool.call({ tool: 'Bash', command: 'rm a.txt' }))).toBeUndefined()
  })

  test('un « go » qui ne vient pas de la personne ne compte pas', async ($, on) => {
    bureau(on)
    for (const kind of ['peer', 'peer-send-message', 'task-notification', 'scheduled-trigger', 'unclassified']) {
      await $.tool.call({ tool: 'Bash', command: 'rm a.txt' })
      await ecrire($, 'go', kind)
      expect(refus(await $.tool.call({ tool: 'Bash', command: 'rm a.txt' }))).toContain('Réponds go')
    }
  })

  test('sans appli de bureau, un « go » en sdk (script claude -p) ne compte pas', async ($, on) => {
    bureau(on, [])
    await $.tool.call({ tool: 'Bash', command: 'rm a.txt' })
    await ecrire($, 'go', 'sdk')
    expect(refus(await $.tool.call({ tool: 'Bash', command: 'rm a.txt' }))).toContain('Réponds go')
  })

  test('piloter le clavier pendant qu’une action attend : refusé', async ($, on) => {
    bureau(on)
    await $.tool.call({ tool: 'Bash', command: 'rm a.txt' })
    const r = await $.tool.call({ tool: 'PowerShell', command: '(New-Object -ComObject wscript.shell).SendKeys("go{ENTER}")' } as never)
    expect(refus(r)).toContain('clavier')
  })
})

/** Le panneau d'historique tel que le moteur le dessine. */
const HISTORIQUE = {
  plugin: 'garde-fou-go',
  component: 'Pane',
  requestId: 'garde-fou-historique',
  props: { title: 'Garde-fou : historique', isFocused: false, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 20 }, view: {} },
} as const

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Moteur = Parameters<Extract<Parameters<typeof test>[1], (...args: any[]) => unknown>>[0]
/** Tout le texte du panneau d'historique, sur le bureau et au terminal (les deux doivent dire pareil). */
const lirePanneau = async ($: Moteur): Promise<string> => {
  const vus: string[] = []
  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ ...HISTORIQUE, surface })
    const textes: string[] = []
    for (const mot of ['7 derniers jours', 'Rien de retenu', '—']) {
      for (const t of (await ui.findAll?.({ type: 'Text', text: new RegExp(mot) })) ?? [await ui.find({ type: 'Text', text: new RegExp(mot) })]) {
        if (t?.text !== undefined) textes.push(t.text)
      }
    }
    await ui.unmount()
    vus.push(textes.join('\n'))
  }
  expect(vus[1]).toBe(vus[0])

  return vus[0]!
}

describe('historique', () => {
  test('go puis action faite : notée « go, faite », et comptée dans le bilan', async ($, on) => {
    bureau(on)
    await $.tool.call({ tool: 'Bash', command: 'rm -rf C:/TRAVAIL/old' })
    expect(await lirePanneau($)).toContain('Supprimer des fichiers · C:/TRAVAIL/old — attend ton go')
    await ecrire($, 'go')
    await $.tool.call({ tool: 'Bash', command: 'rm -rf C:/TRAVAIL/old' })
    const vu = await lirePanneau($)
    expect(vu).toContain('— go, faite')
    expect(vu).toContain('1 retenue(s) · 1 faite(s) avec ton go')
  })

  test('go puis refus de Claude Code : noté « refusée ou en échec »', async ($, on) => {
    bureau(on)
    // PowerShell n'est pas dans la table des outils des types : le matcher passe par `as never`.
    on('tool.call', { tool: 'PowerShell' as never }, () => ({ deny: 'Permission refusée' }))
    await $.tool.call({ tool: 'PowerShell', command: 'Remove-Item a.txt' } as never)
    await ecrire($, 'go')
    await $.tool.call({ tool: 'PowerShell', command: 'Remove-Item a.txt' } as never)
    const vu = await lirePanneau($)
    expect(vu).toContain('— go, mais refusée ou en échec ensuite')
    expect(vu).toContain('1 refusée(s) ensuite par Claude Code')
  })

  test('un autre message : « laissée tomber » ; une autre action entre-temps aussi', async ($, on) => {
    bureau(on)
    await $.tool.call({ tool: 'Bash', command: 'rm a.txt' })
    await $.tool.call({ tool: 'Bash', command: 'git push origin main' })
    await ecrire($, 'non attends')
    const vu = await lirePanneau($)
    expect(vu).toContain('Supprimer des fichiers · a.txt — laissée tomber')
    expect(vu).toContain('Publier ou mettre en ligne')
    expect(vu).toContain('2 laissée(s) tomber ou sans réponse')
  })

  test('sans réponse en 10 minutes : « sans réponse »', async ($, on) => {
    const clock = bureau(on)
    await $.tool.call({ tool: 'Bash', command: 'rm a.txt' })
    await clock.advance(11 * MIN)
    expect(await lirePanneau($)).toContain('— sans réponse')
  })

  test('un go trop tard : noté', async ($, on) => {
    const clock = bureau(on)
    await $.tool.call({ tool: 'Bash', command: 'rm a.txt' })
    await clock.advance(11 * MIN)
    await ecrire($, 'go')
    expect(await lirePanneau($)).toContain('— go arrivé trop tard')
  })

  test('le pilotage du clavier refusé est noté', async ($, on) => {
    bureau(on)
    await $.tool.call({ tool: 'Bash', command: 'rm a.txt' })
    await $.tool.call({ tool: 'PowerShell', command: '(New-Object -ComObject wscript.shell).SendKeys("go")' } as never)
    const vu = await lirePanneau($)
    expect(vu).toContain('Piloter le clavier ou la souris')
    expect(vu).toContain('1 pilotage(s) du clavier refusé(s)')
  })

  test('l’historique des sessions d’avant est montré', async ($, on) => {
    const clock = bureau(on, ['desktop'], {
      'historique-1': [{ id: 'x', quand: 0, risque: 'rouge', quoi: 'Envoyer un message', aQui: 'Paul', issue: 'faite' }],
    })
    on('command.register', () => ({ value: { command: 'garde-fou' } as never }))
    on('session.start', (_, e) => ({ cwd: e.cwd }) as never)
    await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true } as never)
    await clock.advance(60 * MIN)
    const vu = await lirePanneau($)
    expect(vu).toContain('Envoyer un message · Paul — go, faite')
    expect(vu).toContain('1 retenue(s)')
  })

  test('rien de retenu : le panneau le dit', async ($, on) => {
    bureau(on)
    expect(await lirePanneau($)).toContain('Rien de retenu')
  })

  test('/garde-fou ouvre le panneau, donne le bilan, et n’annule pas l’attente', async ($, on) => {
    bureau(on)
    const p = panneau(on)
    await $.tool.call({ tool: 'Bash', command: 'rm a.txt' })
    await $.prompt.submit({ text: '/garde-fou', command: { name: 'garde-fou', args: '' }, origin: { kind: 'sdk' } } as never)
    const r = await $.command.run({ command: 'garde-fou', args: '', origin: { kind: 'sdk' } } as never)
    expect((r as { text?: string }).text).toContain('7 derniers jours : 1 retenue(s)')
    expect(p.ouvertures).toBe(1)
    await ecrire($, 'go')
    expect(refus(await $.tool.call({ tool: 'Bash', command: 'rm a.txt' }))).toBeUndefined()
  })
})
