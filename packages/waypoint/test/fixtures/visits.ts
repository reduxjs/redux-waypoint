import type { Middleware } from '@reduxjs/toolkit'

import { createSlice } from '@reduxjs/toolkit'

export const visits = createSlice({
  name: 'visits',
  initialState: 0,
  reducers: { increment: (count) => count + 1 },
})

/** A dispatch extension with a return value that a plain Redux dispatch cannot produce. */
export const readVisits: Middleware<(action: 'readVisits') => number, { visits: number }> =
  ({ getState }) =>
  (next) =>
  (action) =>
    action === 'readVisits' ? getState().visits : next(action)
