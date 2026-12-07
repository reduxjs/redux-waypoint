import { createApi, fakeBaseQuery } from '@reduxjs/toolkit/query/react'

import { cities, readForecast } from './weather-data'

/**
 * An ordinary RTK Query API. Loaders run its queries on the server, and Waypoint delivers the results to the browser's
 * cache. Its hooks work as they do in any React application.
 */
export const weatherApi = createApi({
  reducerPath: 'weatherApi',
  baseQuery: fakeBaseQuery<{ status: number }>(),
  endpoints: (build) => ({
    getCities: build.query<typeof cities, void>({
      queryFn: () => ({ data: cities }),
    }),
    getForecast: build.query({
      queryFn(cityId: string) {
        const forecast = readForecast(cityId)
        return forecast ? { data: forecast } : { error: { status: 404 } }
      },
    }),
  }),
})

export const { useGetForecastQuery } = weatherApi
