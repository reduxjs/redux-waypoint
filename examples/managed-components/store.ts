import type { LoaderArgs } from '@reduxjs/waypoint'

import { defineStore } from '@reduxjs/waypoint'

import { productsApi } from './products-api'

const createStore = defineStore({ apis: [productsApi] })

export default createStore

type AppStore = ReturnType<typeof createStore>
export type AppState = ReturnType<AppStore['getState']>

export type AppLoaderArgs<Module, Inputs extends object = never> = LoaderArgs<Module, AppStore, Inputs>
