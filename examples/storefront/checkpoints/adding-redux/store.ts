import { createSlice, type PayloadAction } from '@reduxjs/toolkit'
import { defineStore } from '@reduxjs/waypoint'

const initialState: string[] = []

const recent = createSlice({
  name: 'recent',
  initialState,
  reducers: {
    viewed(ids, action: PayloadAction<string>) {
      const id = action.payload
      return [id, ...ids.filter((previous) => previous !== id)].slice(0, 3)
    },
  },
})

export const { viewed } = recent.actions

const createStore = defineStore({ reducer: { recent: recent.reducer } })

export default createStore

export type AppStore = ReturnType<typeof createStore>

export type AppState = ReturnType<AppStore['getState']>
