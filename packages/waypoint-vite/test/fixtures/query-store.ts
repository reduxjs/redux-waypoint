import { createApi, fakeBaseQuery } from '@reduxjs/toolkit/query'
import { defineStore } from '@reduxjs/waypoint'

type Summary = { id: string; openTasks: number }

export const projectsApi = createApi({
  reducerPath: 'projectsApi',
  baseQuery: fakeBaseQuery<{ status: number }>(),
  endpoints: (build) => ({
    getSummary: build.query<Summary, string>({
      queryFn(id) {
        // A held summary stays pending for the rest of the response.
        if (id === 'held') return new Promise<never>(() => {})

        return id === 'missing' ? { error: { status: 404 } } : { data: { id, openTasks: 3 } }
      },
    }),
  }),
})

const createStore = defineStore({
  reducer: {
    visits: (state: number = 0, action: { type: string }) => (action.type === 'visited' ? state + 1 : state),
    [projectsApi.reducerPath]: projectsApi.reducer,
  },
  middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(projectsApi.middleware),
  apis: [projectsApi],
})

export default createStore
export type AppStore = ReturnType<typeof createStore>
export type State = ReturnType<AppStore['getState']>
