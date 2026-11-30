/**
 * Ce qu'est devenue une action retenue :
 * - `attend` : refusée, en attente d'un « go » (sans réponse après 10 min, elle s'affiche « sans réponse ») ;
 * - `go` : « go » reçu, l'appel n'a pas encore été relancé ;
 * - `faite` : « go » reçu et l'action est passée ;
 * - `bloquee` : « go » reçu, mais Claude Code l'a refusée ensuite (ses propres permissions) ;
 * - `laissee` : un autre message que « go », ou une autre action retenue entre-temps ;
 * - `trop-tard` : un « go » arrivé après 10 minutes ;
 * - `clavier` : Claude a voulu piloter le clavier ou la souris pendant une attente.
 */
export type Issue = 'attend' | 'go' | 'faite' | 'bloquee' | 'laissee' | 'trop-tard' | 'clavier'

/** Une ligne de l'historique. */
export type Entree = {
  id: string
  /** Heure (ms depuis 1970) où l'action a été retenue. */
  quand: number
  risque: 'rouge' | 'orange'
  quoi: string
  aQui: string
  issue: Issue
}

declare module 'claude-code' {
  interface PluginState {
    'garde-fou-go': { historique: Shaped<Entree[]> }
  }
}
