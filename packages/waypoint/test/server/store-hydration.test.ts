import type { UnknownAction } from '@reduxjs/toolkit'

import { combineReducers } from '@reduxjs/toolkit'
import { expect, test } from 'vitest'

import {
  finishDelivery,
  refreshDelivery,
  restoreSlices,
  startDelivery,
  stateChanges,
  withDocumentHydration,
} from '../../src/internal/hydration'

const route = { pathname: '/projects/42', pattern: '/projects/:id' }
const reduce = withDocumentHydration(
  combineReducers({
    waypoint: (state = route) => state,
    visits: (state = 0, action: UnknownAction) => (action.type === 'visit' ? state + 1 : state),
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
  expect(stateChanges(initial, reduce(edited, { type: 'undo' }))).toEqual({ slices: {} })
})

test('replays serialized delivery actions from a saved Redux state', () => {
  const initial = reduce(undefined, { type: 'init' })
  const delivery = startDelivery(route, { slices: {} })
  const actions = [
    delivery,
    { type: 'edit' },
    { type: 'undo' },
    restoreSlices(delivery.meta, { slices: { draft: 'Remote', visits: 1 } }),
    finishDelivery(delivery.meta),
  ]
  const recorded: UnknownAction[] = JSON.parse(JSON.stringify(actions))

  const saved = recorded.slice(0, 3).reduce((state, action) => reduce(state, action), initial)
  const restored = reduce(structuredClone(saved), recorded[3]!)
  expect(restored.visits).toBe(1)
  expect(restored.draft).toBe('')

  const finished = reduce(restored, recorded[4]!)
  expect(finished).toEqual({
    waypoint: { ...route, localEdits: ['draft'], serverSlices: ['visits'] },
    visits: 1,
    draft: '',
  })
  expect(reduce(saved, structuredClone(actions[3]!))).toEqual(restored)
  expect(actions.reduce((state, action) => reduce(state, action), initial)).toEqual(finished)
})

test('a refresh keeps local edits before, between and during deliveries', () => {
  const first = startDelivery(route, { slices: {} })
  const refresh = refreshDelivery({ slices: { draft: 'New draft', visits: 2 } }, {})
  const initial = reduce(undefined, { type: 'init' })
  const document = reduce(initial, first)

  // Server changes do not establish local ownership. The user's later edit does.
  const fromServer = reduce(document, restoreSlices(first.meta, { slices: { visits: 1 } }))
  const finished = reduce(fromServer, finishDelivery(first.meta))
  const edited = reduce(finished, { type: 'edit' })
  const refreshed = reduce(edited, refresh)
  expect(refreshed).toMatchObject({ draft: 'Edited locally', visits: 2 })

  const undone = reduce(refreshed, { type: 'undo' })
  const visited = reduce(undone, { type: 'visit' })
  const streamed = reduce(visited, restoreSlices(refresh.meta, { slices: { draft: 'Late draft', visits: 20 } }))
  expect(streamed).toBe(visited)
  expect(streamed).toMatchObject({ draft: '', visits: 3 })

  expect(reduce(streamed, restoreSlices(first.meta, { slices: { visits: 99 } }))).toBe(streamed)
  expect(reduce(streamed, finishDelivery(first.meta))).toBe(streamed)

  // A new visit to the same URL follows ordinary navigation rules.
  const next = reduce(streamed, startDelivery(route, { slices: { draft: 'New page' } }))
  expect(next).toMatchObject({ draft: 'New page', waypoint: { localEdits: [] } })
})

test('a refresh reconciles previously delivered slices even when their new value is the reducer default', () => {
  const initial = reduce(undefined, { type: 'init' })
  // An ordinary navigation can carry an untouched browser slice forward from a different page.
  const previous = reduce(initial, startDelivery(route, { slices: { draft: 'Previous page' } }))
  const current = startDelivery(route, { slices: {} })
  const navigated = reduce(previous, current)
  const delivered = reduce(navigated, restoreSlices(current.meta, { slices: { visits: 5 } }))
  const finished = reduce(delivered, finishDelivery(current.meta))

  const refresh = refreshDelivery({ slices: {} }, initial)
  const refreshed = reduce(finished, refresh)
  expect(refreshed).toMatchObject({ visits: 0, draft: 'Previous page' })

  // An edit during the request takes precedence over the same checkpoint.
  const edited = reduce(finished, { type: 'visit' })
  expect(reduce(edited, refresh)).toMatchObject({ visits: 6, draft: 'Previous page' })

  expect(reduce(refreshed, restoreSlices(current.meta, { slices: { visits: 9 } }))).toBe(refreshed)
})
