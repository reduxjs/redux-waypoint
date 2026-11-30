import { prepareStore } from '../../src/store'
import { visits } from './visits'

const createStore = prepareStore({ reducer: { visits: visits.reducer } })

export function createVisitsStore() {
  return createStore({ pathname: '/', pattern: '/' })
}
