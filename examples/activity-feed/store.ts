import { defineStore } from '@reduxjs/waypoint'

import { feedApi } from './feed-api'

const createStore = defineStore({ apis: [feedApi] })

export default createStore

export type AppStore = ReturnType<typeof createStore>
