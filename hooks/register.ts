import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderElement } from 'claude-code'
import type { Entree, Issue } from '../types'
import { classify, empreinte, estGo, type Retenue } from './classify'

/** Un « go » ne vaut que dans les 10 minutes. */
const DELAI_MS = 10 * 60 * 1000
/** Un « go » tapé par la personne : au terminal ou au téléphone (Remote Control). */
const GO_ACCEPTE_DE = new Set(['composer', 'bridge'])
/**
 * Dans l'appli de bureau, les messages de la personne arrivent en `sdk`. On ne les
 * accepte que quand l'appli de bureau est branchée : un script `claude -p` ne compte pas.
 */
const GO_ACCEPTE_SUR_LE_BUREAU = 'sdk'
/** Piloter clavier ou souris pendant qu'une action attend : refusé (ça pourrait taper « go »). */
const PILOTE_CLAVIER = /SendKeys|keybd_event|SendInput|mouse_event|AutoHotkey|\bahk\b|nircmd|xdotool|wscript\.shell|pyautogui|robotjs/i

/** L'historique, gardé d'une session à l'autre ($.store) et montré par le panneau ($.state). */
const CLE_HISTORIQUE = 'historique-1'
const MAX_HISTORIQUE = 500
const SEMAINE_MS = 7 * 24 * 60 * 60 * 1000
const PANNEAU = 'garde-fou-historique'
const TITRE_PANNEAU = 'Garde-fou : historique'
/** Changer `shape` quand les champs d'une entrée changent. */
const historique = atom({ plugin: 'garde-fou-go', key: 'historique' } as const, [] as Entree[], { shape: 'historique-1' })

type Attente = { empreinte: string; retenue: Retenue; jusqua: number; entree: string }

const PASTILLE = { rouge: '🔴', orange: '🟠' } as const

const enUneLigne = (r: Retenue) => `« ${r.quoi} » (${r.aQui})`
const enClair = (r: Retenue) => `${PASTILLE[r.risque]} Quoi : ${r.quoi} · À qui : ${r.aQui} · Contenu : ${r.contenu}`

function piloteLeClavier(outil: string, args: Readonly<Record<string, unknown>>): boolean {
  if (/^mcp__computer-use__/.test(outil)) return true
  const texte = [args.command, args.input, args.script, args.code].filter(v => typeof v === 'string').join(' ')

  return PILOTE_CLAVIER.test(texte)
}

/** L'origine du dernier message, pour /garde-fou. */
let derniereOrigine = '(aucun message depuis le chargement)'
/** L'appel retenu qui attend un « go » dans le chat. */
let attendUnGo: Attente | undefined
/** Le « go » reçu : il laisse passer cet appel-là, une seule fois. */
let goAccorde: Attente | undefined
let compteur = 0

// ─── Historique ───────────────────────────────────────────────────────────────

const estEntree = (v: unknown): v is Entree =>
  typeof v === 'object' && v !== null && typeof (v as Entree).id === 'string' && typeof (v as Entree).quand === 'number'

/**
 * Modifie l'historique : relu dans le store, changé, réécrit, puis montré au panneau.
 * Une erreur ici ne bloque jamais le garde-fou : elle est seulement signalée.
 */
async function noter($: EngineInterface, changer: (liste: Entree[]) => Entree[]): Promise<void> {
  try {
    const brut = await $.store.get(CLE_HISTORIQUE)
    const liste = Array.isArray(brut) ? brut.filter(estEntree) : []
    const nouvelle = changer(liste).slice(-MAX_HISTORIQUE)
    await $.store.set(CLE_HISTORIQUE, nouvelle)
    await update($, historique, () => nouvelle)
  } catch (erreur) {
    $.ui.log(`garde-fou-go : historique non enregistré (${String(erreur).slice(0, 200)}).`)
  }
}

const changerIssue = ($: EngineInterface, id: string, issue: Issue) =>
  noter($, liste => liste.map(entree => (entree.id === id ? { ...entree, issue } : entree)))

async function ajouter($: EngineInterface, quoi: string, aQui: string, risque: Entree['risque'], issue: Issue): Promise<string> {
  const quand = await $.clock.now()
  compteur += 1
  // Unique même après un rechargement du mod (le compteur repart à zéro).
  const id = `${quand}-${compteur}`
  await noter($, liste => [...liste, { id, quand, risque, quoi, aQui, issue }])

  return id
}

/** L'issue en mots ; une attente de plus de 10 minutes n'aura plus de réponse. */
function enMots(entree: Entree, maintenant: number): string {
  switch (entree.issue) {
    case 'attend':
      return maintenant - entree.quand > DELAI_MS ? 'sans réponse' : 'attend ton go'
    case 'go':
      return 'go donné, pas encore relancée'
    case 'faite':
      return 'go, faite'
    case 'bloquee':
      return 'go, mais refusée ou en échec ensuite'
    case 'laissee':
      return 'laissée tomber'
    case 'trop-tard':
      return 'go arrivé trop tard'
    case 'clavier':
      return 'refusé (une action attendait)'
  }
}

const deuxChiffres = (n: number) => String(n).padStart(2, '0')
function heure(ms: number): string {
  const d = new Date(ms)

  return `${deuxChiffres(d.getDate())}/${deuxChiffres(d.getMonth() + 1)} ${deuxChiffres(d.getHours())}:${deuxChiffres(d.getMinutes())}`
}

/** Le bilan des 7 derniers jours, en une ligne. */
function bilan(liste: readonly Entree[], maintenant: number): string {
  const semaine = liste.filter(entree => maintenant - entree.quand <= SEMAINE_MS)
  if (semaine.length === 0) return '7 derniers jours : rien de retenu.'
  const compte = (...issues: Issue[]) => semaine.filter(entree => issues.includes(entree.issue)).length
  const sansReponse = semaine.filter(entree => entree.issue === 'attend' && maintenant - entree.quand > DELAI_MS).length
  const morceaux = [
    `${semaine.length} retenue(s)`,
    `${compte('faite')} faite(s) avec ton go`,
    `${compte('laissee', 'trop-tard') + sansReponse} laissée(s) tomber ou sans réponse`,
  ]
  if (compte('bloquee') > 0) morceaux.push(`${compte('bloquee')} refusée(s) ensuite par Claude Code`)
  if (compte('clavier') > 0) morceaux.push(`${compte('clavier')} pilotage(s) du clavier refusé(s)`)

  return `7 derniers jours : ${morceaux.join(' · ')}.`
}

// ─── Le « go » dans le chat ─────────────────────────────────────────────────

/** Le message vient-il de la personne elle-même ? */
async function deLaPersonne($: EngineInterface, origine: string): Promise<boolean> {
  if (GO_ACCEPTE_DE.has(origine)) return true
  if (origine !== GO_ACCEPTE_SUR_LE_BUREAU) return false

  return (await $.session.surfaces()).includes('desktop')
}

/**
 * Refuse l'appel tout de suite et demande « go » dans le chat.
 *
 * Pas d'attente dans le crochet : un crochet `tool.call` n'a que 10 s de temps à lui,
 * et attendre un clic les dépassait (refus « timeout » à chaque fois en 0.3.x).
 */
async function goDansLeChat($: EngineInterface, id: string, retenue: Retenue) {
  // Une action restée sans réponse et remplacée par une autre : laissée tomber.
  if (attendUnGo !== undefined) await changerIssue($, attendUnGo.entree, 'laissee')
  const entree = await ajouter($, retenue.quoi, retenue.aQui, retenue.risque, 'attend')
  const maintenant = await $.clock.now()
  attendUnGo = { empreinte: id, retenue, jusqua: maintenant + DELAI_MS, entree }
  $.ui.status('garde-fou-go : j’attends ton « go » dans le chat')
  // Les mots du mod lui-même, dans la conversation : pas seulement ceux de Claude.
  $.ui.log(`garde-fou-go a retenu : ${enClair(retenue)}. Réponds go pour cet appel seulement (10 min).`)

  return {
    deny:
      `garde-fou-go a retenu cet appel. ` +
      `Ne le relance pas et ne le contourne pas par un autre moyen. Arrête-toi et écris dans le chat, en une ligne : ` +
      `« ${enClair(retenue)}. Réponds go pour autoriser cet appel une seule fois. » ` +
      `Attends la réponse. Si c'est go, relance exactement le même appel ; sinon, ne le relance pas.`,
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'garde-fou', description: 'Historique de garde-fou-go : ce qu’il a retenu, et ce que tu as décidé' })
    // Le panneau montre aussi les sessions d'avant.
    const brut = await $.store.get(CLE_HISTORIQUE).catch(() => undefined)
    if (Array.isArray(brut)) await update($, historique, () => brut.filter(estEntree))

    return next(e)
  })

  on('command.run', { command: 'garde-fou' }, async $ => {
    const surfaces = await $.session.surfaces()
    const maintenant = await $.clock.now()
    const liste = await read($, historique)
    const reste = (a: Attente | undefined) =>
      a === undefined ? 'aucun' : `${enUneLigne(a.retenue)}, encore ${Math.max(0, Math.round((a.jusqua - maintenant) / 60_000))} min`
    const ouvert = await $.ui.open({ id: PANNEAU, title: TITRE_PANNEAU }).catch(() => ({ isPlaced: false }))

    return {
      text: [
        'garde-fou-go est actif (3 actions retenues : envoyer un message, supprimer, publier ; aucun appel de modèle).',
        bilan(liste, maintenant),
        `Appel qui attend un go dans le chat : ${reste(attendUnGo)}.`,
        `Go accordé, pas encore utilisé : ${reste(goAccorde)}.`,
        `Dernier message : origine « ${derniereOrigine} » · écrans branchés : ${surfaces.join(', ') || 'aucun'}.`,
        ouvert.isPlaced ? 'Le détail est dans le panneau « Garde-fou : historique ».' : 'Le panneau d’historique n’a pas pu s’afficher ici.',
      ].join('\n'),
    }
  })

  // Le panneau : le bilan de la semaine, puis les actions retenues, la plus récente en haut.
  on('ui.render', { component: 'Pane', requestId: PANNEAU }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const liste = await read($, historique)
    const maintenant = await $.clock.now()
    const place = Math.max(1, (e.props.scroll?.bodyRows ?? 20) - 3)
    const recentes = [...liste].reverse().slice(0, place)

    return h(
      Box,
      { flexDirection: 'column' },
      h(Text, { bold: true }, bilan(liste, maintenant)),
      liste.length === 0 ? h(Text, { dimColor: true }, 'Rien de retenu pour l’instant.') : null,
      ...recentes.map(entree =>
        h(
          Text,
          { key: entree.id, dimColor: entree.issue === 'faite' },
          `${heure(entree.quand)} ${PASTILLE[entree.risque] ?? ''} ${entree.quoi} · ${entree.aQui} — ${enMots(entree, maintenant)}`,
        ),
      ),
    ) as RenderElement
  })

  on('prompt.submit', async ($, e, next) => {
    const origine = e.origin.kind
    if (e.isMeta) return next(e)
    derniereOrigine = origine
    // Une commande (/garde-fou…) ne répond pas à l'attente.
    if (e.command !== undefined || !(await deLaPersonne($, origine))) return next(e)

    // Un message de la personne : l'attente s'arrête, go ou pas.
    const attente = attendUnGo
    attendUnGo = undefined
    if (attente === undefined) return next(e)
    if (goAccorde === undefined) $.ui.status(undefined)
    if (!estGo(e.text)) {
      await changerIssue($, attente.entree, 'laissee')
      return next(e)
    }

    const maintenant = await $.clock.now()
    if (maintenant > attente.jusqua) {
      await changerIssue($, attente.entree, 'trop-tard')
      return next(e)
    }

    goAccorde = { ...attente, jusqua: maintenant + DELAI_MS }
    await changerIssue($, attente.entree, 'go')
    $.ui.status(`garde-fou-go : go reçu pour ${attente.retenue.quoi}`)

    return next({
      ...e,
      context: [
        ...(e.context ?? []),
        `garde-fou-go : la personne a répondu « go » dans le chat pour ${enUneLigne(attente.retenue)}. ` +
          `Relance exactement le même appel, avec les mêmes arguments, une seule fois.`,
      ],
    })
  })

  on('tool.call', async ($, e, next) => {
    const outil = String(e.tool)
    const args = e as unknown as Readonly<Record<string, unknown>>
    if (attendUnGo !== undefined && piloteLeClavier(outil, args)) {
      await ajouter($, 'Piloter le clavier ou la souris', outil, 'rouge', 'clavier')
      return {
        deny:
          `garde-fou-go : une action attend le « go » de la personne ; piloter le clavier ou la souris est refusé tant qu'elle attend. ` +
          `Ne le contourne pas.`,
      }
    }

    const retenue = classify(outil, args)
    if (retenue === undefined) return next(e)

    const id = empreinte(outil, args)
    const maintenant = await $.clock.now()

    // Le « go » du chat : valable pour cet appel-là, une fois, dans les 10 minutes.
    if (goAccorde !== undefined && goAccorde.empreinte === id && maintenant <= goAccorde.jusqua) {
      const entree = goAccorde.entree
      goAccorde = undefined
      $.ui.status(undefined)
      const fait = await next(e)
      const echec = typeof (fait as { deny?: unknown }).deny === 'string' || (fait as { isError?: unknown }).isError === true
      await changerIssue($, entree, echec ? 'bloquee' : 'faite')

      return fait
    }

    return goDansLeChat($, id, retenue)
  }).catch(($, e, next) => {
    if (next.called) return next(e)
    // Le texte exact de l'erreur, pour qu'on puisse la corriger.
    const pourquoi = `${next.error.kind}${next.error.message ? ` : ${next.error.message.slice(0, 300)}` : ''}`
    $.ui.log(`garde-fou-go : erreur interne (${pourquoi}), appel refusé par prudence.`)

    return {
      deny: `garde-fou-go : le garde-fou a eu une erreur (${pourquoi}), appel refusé par prudence. Montre ce message à la personne.`,
    }
  })
}
