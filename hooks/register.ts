import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderElement, Timer } from 'claude-code'
import type { Demande } from '../types'
import { classify, empreinte, estGo, type Retenue } from './classify'

/** Sans réponse au bout de 10 minutes : refus. */
const DELAI_MS = 10 * 60 * 1000
/** Le panneau Go / Annuler, à côté du chat. */
const PANNEAU = 'garde-fou'
/** Un « go » dans le chat ne compte que tapé par la personne : au clavier du terminal ou au téléphone. */
const GO_ACCEPTE_DE = new Set(['composer', 'bridge'])
/** Un message tapé à l'ordinateur (terminal, appli) : les boutons redeviennent visibles. */
const DE_L_ORDINATEUR = new Set(['composer', 'sdk'])

type Attente = { empreinte: string; retenue: Retenue; jusqua: number }
type Reponse = 'go' | 'annuler' | 'delai' | 'ferme' | 'sans-panneau'

const PASTILLE = { rouge: '🔴', orange: '🟠' } as const

const enUneLigne = (r: Retenue) => `« ${r.quoi} » (${r.aQui})`
const enClair = (r: Retenue) => `${PASTILLE[r.risque]} Quoi : ${r.quoi} · À qui : ${r.aQui} · Contenu : ${r.contenu}`

/** Ce que le panneau montre. Changer `shape` quand les champs changent. */
const enAttente = atom({ plugin: 'garde-fou-go', key: 'enAttente' } as const, [] as Demande[], { shape: 'demandes-1' })

/**
 * Qui attend un clic : id → finir(réponse). Seul un clic sur un bouton du panneau
 * (ou les 10 minutes, ou l'abandon de l'appel) y répond : aucun outil, aucun
 * réglage automatique ne peut choisir à la place de la personne.
 */
const enCours = new Map<string, (reponse: Reponse) => void>()
let compteur = 0
/** Quand chaque action est arrivée en tête du panneau : un Go plus rapide qu'1 s est ignoré (double clic). */
const devenuPremier = new Map<string, number>()
const ARMEMENT_MS = 1000
/** Piloter clavier ou souris pendant qu'une action attend : refusé (personne d'autre que toi ne clique Go). */
const PILOTE_CLAVIER = /SendKeys|keybd_event|SendInput|mouse_event|AutoHotkey|\bahk\b|nircmd|xdotool|wscript\.shell|pyautogui|robotjs/i

function piloteLeClavier(outil: string, args: Readonly<Record<string, unknown>>): boolean {
  if (/^mcp__computer-use__/.test(outil)) return true
  const texte = [args.command, args.input, args.script, args.code].filter(v => typeof v === 'string').join(' ')

  return PILOTE_CLAVIER.test(texte)
}

/** Vrai quand le dernier message de la personne est arrivé par Remote Control. */
let dernierMessageParTelephone = false
/** L'origine du dernier message, pour /garde-fou. */
let derniereOrigine = '(aucun message depuis le chargement)'
/** Au téléphone : l'appel retenu qui attend un « go » dans le chat. */
let attendUnGo: Attente | undefined
/** Le « go » reçu : il laisse passer cet appel-là, une seule fois. */
let goAccorde: Attente | undefined

/** Un clic dans le panneau. */
const repondre = (id: string, reponse: Reponse) => enCours.get(id)?.(reponse)

/** Ouvre le panneau et attend Go ou Annuler ; refuse seul au bout de 10 minutes. */
async function demander($: EngineInterface, r: Retenue, signal: AbortSignal): Promise<Reponse> {
  const maintenant = await $.clock.now()
  compteur += 1
  // Unique même après un rechargement du mod (le compteur repart à zéro).
  const id = `${maintenant}-${compteur}`
  const demande: Demande = { id, risque: r.risque, quoi: r.quoi, aQui: r.aQui, contenu: r.contenu, jusqua: maintenant + DELAI_MS }

  const reponse = new Promise<Reponse>(resolve => {
    let timer: Timer | undefined
    const finir = (rep: Reponse) => {
      if (!enCours.has(id)) return
      enCours.delete(id)
      devenuPremier.delete(id)
      timer?.cancel()
      signal.removeEventListener('abort', surAbandon)
      resolve(rep)
    }
    const surAbandon = () => finir('ferme')

    enCours.set(id, finir)
    if (signal.aborted) return finir('ferme')
    signal.addEventListener('abort', surAbandon)
    timer = $.clock.after(DELAI_MS, () => finir('delai'))
  })

  await update($, enAttente, liste => [...liste, demande])
  // Sans `focus` : le panneau ne prend pas le clavier, rien ne peut y « taper » Go.
  // Course avec la réponse : si l'ouverture ne revient jamais, les 10 min jouent quand même.
  const place = await Promise.race([
    $.ui.open({ id: PANNEAU, title: 'Garde-fou : ton Go ?' }).then(
      ouvert => ouvert.isPlaced,
      () => false,
    ),
    reponse.then(() => true),
  ])
  if (!place) repondre(id, 'sans-panneau')

  const rep = await reponse
  await retirer($, id)

  return rep
}

/** Enlève une demande du panneau ; plus rien en attente : le panneau se ferme. */
async function retirer($: EngineInterface, id: string): Promise<void> {
  let vide = false
  // Seulement la sienne : une copie du mod d'avant un rechargement ne doit pas vider le panneau.
  await update($, enAttente, liste => {
    const reste = liste.filter(d => d.id !== id)
    vide = reste.length === 0

    return reste
  })
  if (vide) await $.ui.close({ id: PANNEAU }).catch(() => undefined)
}

/** Le téléphone pilote : dernier message par Remote Control, ou seul un téléphone est branché. */
async function piloteDepuisLeTelephone($: EngineInterface): Promise<boolean> {
  if (dernierMessageParTelephone) return true
  const surfaces = await $.session.surfaces()

  return surfaces.length > 0 && surfaces.every(surface => surface === 'mobile')
}

/** Refuse l'appel et oblige Claude à demander « go » dans le chat. */
async function goDansLeChat($: EngineInterface, id: string, retenue: Retenue, pourquoi: string) {
  const maintenant = await $.clock.now()
  attendUnGo = { empreinte: id, retenue, jusqua: maintenant + DELAI_MS }
  $.ui.status('garde-fou-go : j’attends ton « go » dans le chat')
  // Les mots du mod lui-même, dans la conversation : pas seulement ceux de Claude.
  $.ui.log(`garde-fou-go a retenu : ${enClair(retenue)}. Réponds go pour cet appel seulement (10 min).`)

  return {
    deny:
      `garde-fou-go a retenu cet appel : ${pourquoi}. ` +
      `Ne le relance pas et ne le contourne pas par un autre moyen. Arrête-toi et écris-lui dans le chat, en une ligne : ` +
      `« ${enClair(retenue)}. Réponds go pour autoriser cet appel une seule fois. » ` +
      `Attends sa réponse. S'il répond go, relance exactement le même appel ; sinon, ne le relance pas.`,
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await update($, enAttente, () => [])
    await $.command.register({ name: 'garde-fou', description: 'État de garde-fou-go : origine du dernier message, téléphone, actions en attente' })

    return next(e)
  })

  on('command.run', { command: 'garde-fou' }, async $ => {
    const surfaces = await $.session.surfaces()
    const maintenant = await $.clock.now()
    const reste = (a: Attente | undefined) =>
      a === undefined ? 'aucun' : `${enUneLigne(a.retenue)}, encore ${Math.max(0, Math.round((a.jusqua - maintenant) / 60_000))} min`

    return {
      text: [
        'garde-fou-go est actif (6 actions retenues, aucun appel de modèle).',
        `Dernier message : origine « ${derniereOrigine} ».`,
        `Écrans branchés : ${surfaces.join(', ') || 'aucun'}.`,
        `Mode : ${(await piloteDepuisLeTelephone($)) ? 'téléphone, « go » dans le chat' : 'ordinateur, panneau Go / Annuler'}.`,
        `Actions dans le panneau : ${enCours.size}.`,
        `Appel qui attend un go dans le chat : ${reste(attendUnGo)}.`,
        `Go accordé, pas encore utilisé : ${reste(goAccorde)}.`,
      ].join('\n'),
    }
  })

  // Le panneau : la première action en attente, avec Annuler et Go.
  on('ui.render', { component: 'Pane', requestId: PANNEAU }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const liste = (await read($, enAttente)).filter(d => enCours.has(d.id))
    const d = liste[0]
    if (d === undefined) return h(Text, { dimColor: true }, 'Rien en attente.') as RenderElement
    if (!devenuPremier.has(d.id)) devenuPremier.set(d.id, await $.clock.now())
    const go = async () => {
      // Un Go dans la seconde où l'action s'affiche : sans doute un double clic sur la précédente.
      const depuis = devenuPremier.get(d.id)
      if (depuis === undefined || (await $.clock.now()) - depuis < ARMEMENT_MS) return
      repondre(d.id, 'go')
    }

    return h(
      Box,
      { flexDirection: 'column' },
      h(Text, null, `${PASTILLE[d.risque]} Quoi : ${d.quoi}`),
      h(Text, null, `À qui : ${d.aQui}`),
      h(Text, null, `Contenu : ${d.contenu}`),
      h(Text, { dimColor: true }, 'Go vaut pour cet appel seulement. Sans réponse en 10 min : refus.'),
      liste.length > 1 ? h(Text, { dimColor: true }, `+ ${liste.length - 1} autre(s) action(s) en attente`) : null,
      h(
        Box,
        { flexDirection: 'row', gap: 2 },
        // Une clé par action : un clic ou un Entrée resté sur l'ancienne ne vaut pas pour la nouvelle.
        h(Button, { key: `annuler-${d.id}`, label: 'Annuler', onPress: () => repondre(d.id, 'annuler') }),
        h(Button, { key: `go-${d.id}`, label: 'Go', variant: 'primary', onPress: go }),
      ),
    ) as RenderElement
  })

  // La personne ferme le panneau elle-même : tout ce qui attendait est refusé.
  on('ui.close', async ($, e, next) => {
    if (e.id === PANNEAU && e.origin.kind !== 'plugin') {
      for (const finir of [...enCours.values()]) finir('ferme')
    }

    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    const origine = e.origin.kind
    if (e.isMeta) return next(e)
    derniereOrigine = origine

    if (origine === 'bridge') dernierMessageParTelephone = true
    else if (DE_L_ORDINATEUR.has(origine)) dernierMessageParTelephone = false
    if (!GO_ACCEPTE_DE.has(origine) && !DE_L_ORDINATEUR.has(origine)) return next(e)

    const attente = attendUnGo
    attendUnGo = undefined
    if (attente !== undefined && goAccorde === undefined) $.ui.status(undefined)
    if (attente === undefined || e.command !== undefined || !estGo(e.text) || !GO_ACCEPTE_DE.has(origine)) return next(e)

    const maintenant = await $.clock.now()
    if (maintenant > attente.jusqua) return next(e)

    goAccorde = { ...attente, jusqua: maintenant + DELAI_MS }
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
    if (enCours.size > 0 && piloteLeClavier(outil, args)) {
      return {
        deny:
          `garde-fou-go : une action attend le Go de la personne ; piloter le clavier ou la souris est refusé tant qu'elle attend. ` +
          `Ne le contourne pas.`,
      }
    }

    const retenue = classify(outil, args)
    if (retenue === undefined) return next(e)

    const id = empreinte(outil, args)
    const maintenant = await $.clock.now()

    // Le « go » du chat : valable pour cet appel-là, une fois, dans les 10 minutes.
    if (goAccorde !== undefined && goAccorde.empreinte === id && maintenant <= goAccorde.jusqua) {
      goAccorde = undefined
      $.ui.status(undefined)

      return next(e)
    }

    if (await piloteDepuisLeTelephone($)) {
      return goDansLeChat($, id, retenue, `la personne pilote depuis son téléphone, où les boutons ne s'affichent pas`)
    }

    $.ui.status('garde-fou-go : une action attend ton Go dans le panneau')
    const reponse = await demander($, retenue, next.signal)
    if (enCours.size === 0) $.ui.status(undefined)

    if (reponse === 'go') return next(e)

    if (reponse === 'sans-panneau') {
      return goDansLeChat($, id, retenue, `le panneau Go / Annuler n'a pas pu s'afficher`)
    }

    if (reponse === 'delai') {
      $.ui.toast(`garde-fou-go : 10 min sans réponse, j'ai refusé : ${retenue.quoi}`)

      return {
        deny:
          `garde-fou-go : pas de réponse de la personne en 10 minutes pour ${enUneLigne(retenue)}, appel refusé. ` +
          `Ne le relance pas tant qu'il ne te le redemande pas.`,
      }
    }

    return {
      deny:
        reponse === 'annuler'
          ? `garde-fou-go : la personne a cliqué Annuler pour ${enUneLigne(retenue)}. ` +
            `Ne relance pas cet appel et ne le contourne pas par un autre moyen ; demande-lui comment il veut continuer.`
          : `garde-fou-go : le panneau pour ${enUneLigne(retenue)} a été fermé sans réponse, appel refusé. ` +
            `Ne le relance pas sans l'accord de la personne.`,
    }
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
