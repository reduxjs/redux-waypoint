import { createSlice } from '@reduxjs/toolkit'
import { defineStore } from '@reduxjs/waypoint'

const projectList = createSlice({
  name: 'projectList',
  initialState: { alphabetical: false },
  reducers: {
    sortByName(state) {
      state.alphabetical = true
    },
  },
})

export const { sortByName } = projectList.actions

const createStore = defineStore({ reducer: { projectList: projectList.reducer } })

export default createStore

export type AppStore = ReturnType<typeof createStore>
