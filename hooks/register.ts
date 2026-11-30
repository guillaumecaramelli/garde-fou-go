import type { EngineInterface, Register } from 'claude-code'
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

type Attente = { empreinte: string; retenue: Retenue; jusqua: number }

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
  const maintenant = await $.clock.now()
  attendUnGo = { empreinte: id, retenue, jusqua: maintenant + DELAI_MS }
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
    await $.command.register({ name: 'garde-fou', description: 'État de garde-fou-go : origine du dernier message, go en attente' })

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
        'Mode : « go » dans le chat.',
        `Appel qui attend un go dans le chat : ${reste(attendUnGo)}.`,
        `Go accordé, pas encore utilisé : ${reste(goAccorde)}.`,
      ].join('\n'),
    }
  })

  on('prompt.submit', async ($, e, next) => {
    const origine = e.origin.kind
    if (e.isMeta) return next(e)
    derniereOrigine = origine
    if (!(await deLaPersonne($, origine))) return next(e)

    // Un message de la personne : l'attente s'arrête, go ou pas.
    const attente = attendUnGo
    attendUnGo = undefined
    if (attente !== undefined && goAccorde === undefined) $.ui.status(undefined)
    if (attente === undefined || e.command !== undefined || !estGo(e.text)) return next(e)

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
    if (attendUnGo !== undefined && piloteLeClavier(outil, args)) {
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
      goAccorde = undefined
      $.ui.status(undefined)

      return next(e)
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
