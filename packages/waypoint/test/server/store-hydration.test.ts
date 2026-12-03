import type { UnknownAction } from '@reduxjs/toolkit'

import { combineReducers } from '@reduxjs/toolkit'
import { expect, test } from 'vitest'

import {
  changedSlices,
  finishDelivery,
  restoreSlices,
  startDelivery,
  withDocumentHydration,
} from '../../src/internal/hydration'

const route = { pathname: '/projects/42', pattern: '/projects/:id' }
const reduce = withDocumentHydration(
  combineReducers({
    waypoint: (state = route) => state,
    visits: (state = 0) => state,
    draft: (state = '', action: UnknownAction) => {
      if (action.type === 'edit') return 'Edited locally'
      if (action.type === 'undo') return ''
      return state
    },
  }),
)

test('assigning an initial value conveys no slice ownership at commit', () => {
  const initial = reduce(undefined, { type: 'init' })
  const edited = reduce(initial, { type: 'edit' })
  expect(changedSlices(initial, reduce(edited, { type: 'undo' }))).toEqual({})
})

test('replays serialized delivery actions from a saved Redux state', () => {
  const initial = reduce(undefined, { type: 'init' })
  const delivery = startDelivery(route, {})
  const actions = [
    delivery,
    { type: 'edit' },
    { type: 'undo' },
    restoreSlices(delivery.meta, { draft: 'Remote', visits: 1 }),
    finishDelivery(delivery.meta),
  ]
  const recorded: UnknownAction[] = JSON.parse(JSON.stringify(actions))

  const saved = recorded.slice(0, 3).reduce((state, action) => reduce(state, action), initial)
  const restored = reduce(structuredClone(saved), recorded[3]!)
  expect(restored.visits).toBe(1)
  expect(restored.draft).toBe('')

  const finished = reduce(restored, recorded[4]!)
  expect(finished).toEqual({ waypoint: route, visits: 1, draft: '' })
  expect(reduce(saved, structuredClone(actions[3]!))).toEqual(restored)
  expect(actions.reduce((state, action) => reduce(state, action), initial)).toEqual(finished)
})
