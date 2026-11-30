/** Une action retenue qui attend Go ou Annuler dans le panneau. */
export type Demande = {
  id: string
  risque: 'rouge' | 'orange'
  quoi: string
  aQui: string
  contenu: string
  /** Heure (ms) du refus automatique. */
  jusqua: number
}

declare module 'claude-code' {
  interface PluginState {
    'garde-fou-go': { enAttente: Shaped<Demande[]> }
  }
}
