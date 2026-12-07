import { createSlice } from '@reduxjs/toolkit'
import { defineStore } from '@reduxjs/waypoint'

import { weatherApi } from './weather-api'

/** Which unit to show temperatures in. Only the browser changes it. */
const units = createSlice({
  name: 'units',
  initialState: { unit: 'C' as 'C' | 'F' },
  reducers: {
    toggleUnit(state) {
      state.unit = state.unit === 'C' ? 'F' : 'C'
    },
  },
  selectors: {
    selectUnit: (state) => state.unit,
  },
})

export const { toggleUnit } = units.actions
export const { selectUnit } = units.selectors

const createStore = defineStore({
  reducer: { units: units.reducer, [weatherApi.reducerPath]: weatherApi.reducer },
  middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(weatherApi.middleware),
  // Listing the API lets Waypoint deliver its cache entries from the server to the browser.
  apis: [weatherApi],
})

export default createStore

export type AppStore = ReturnType<typeof createStore>

export type AppState = ReturnType<AppStore['getState']>
