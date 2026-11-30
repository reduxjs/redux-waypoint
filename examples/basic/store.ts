import { createSlice } from '@reduxjs/toolkit'

import { prepareStore } from '../../packages/waypoint/src/store'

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

export const createStore = prepareStore({ reducer: { projectList: projectList.reducer } })

export type AppStore = ReturnType<typeof createStore>
