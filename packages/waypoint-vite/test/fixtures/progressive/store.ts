import { defineStore } from '@reduxjs/waypoint'

type CardsLoaded = { type: string; cards?: string }

const createStore = defineStore({
  reducer: {
    cards: (state = 'none', action: CardsLoaded) => (action.type === 'cardsLoaded' && action.cards) || state,
  },
})

export default createStore
export type AppStore = ReturnType<typeof createStore>
export type State = ReturnType<AppStore['getState']>
