import { defineStore } from '../../src/store'
import { visits } from './visits'

const createStore = defineStore({ reducer: { visits: visits.reducer } })

export function createVisitsStore() {
  return createStore({ pathname: '/', pattern: '/' })
}
