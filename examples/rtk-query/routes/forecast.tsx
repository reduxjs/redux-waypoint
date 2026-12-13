import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppState, AppStore } from '../store'

import { Link, response } from '@reduxjs/waypoint'

import { selectUnit } from '../store'
import { useGetForecastQuery, weatherApi } from '../weather-api'

type Module = typeof import('./forecast')

export async function loader({ params, store }: LoaderArgs<Module, AppStore>) {
  const { cityId } = params
  if (!cityId) throw new Response('Missing city', { status: 400 })

  const { error } = await store.dispatch(weatherApi.endpoints.getForecast.initiate(cityId))
  if (error) {
    if ('status' in error && error.status === 404) return response({ cityId }, { status: 404 })
    throw error
  }

  return { cityId }
}

function toUnit(celsius: number, unit: 'C' | 'F') {
  return unit === 'C' ? celsius : Math.round((celsius * 9) / 5 + 32)
}

/**
 * Combine the cached forecast with the unit preference. When either changes, in the cache or in the units slice, the
 * selector runs again and the page updates.
 */
export function select(state: AppState, { loaderData }: SelectArgs<Module>) {
  const forecast = weatherApi.endpoints.getForecast.select(loaderData.cityId)(state).data
  const unit = selectUnit(state)

  return {
    unit,
    cityName: forecast?.cityName,
    checkedAt: forecast?.checkedAt,
    days: forecast?.days.map((day) => ({ ...day, high: toUnit(day.highC, unit), low: toUnit(day.lowC, unit) })),
  }
}

export default function Forecast({ data, loaderData }: RouteProps<Module>) {
  // The hook finds the entry the server delivered, so it doesn't fetch it again. Pass the loader's argument so both
  // use the same cache entry.
  const { isFetching, refetch } = useGetForecastQuery(loaderData.cityId, { skip: !data.days })

  if (!data.days) {
    return (
      <>
        <p>There's no forecast for this city.</p>
        <Link to="/">Back to the cities</Link>
      </>
    )
  }

  return (
    <>
      <h2>Forecast for {data.cityName}</h2>
      <table>
        <thead>
          <tr>
            <th>Day</th>
            <th>High</th>
            <th>Low</th>
            <th>Outlook</th>
          </tr>
        </thead>
        <tbody>
          {data.days.map((day) => (
            <tr key={day.day}>
              <td>{day.day}</td>
              <td>
                {day.high}°{data.unit}
              </td>
              <td>
                {day.low}°{data.unit}
              </td>
              <td>{day.summary}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {/* Format in UTC so the server's HTML and the browser's first render show the same time. */}
      <p>Checked at {data.checkedAt?.slice(11, 19)} UTC</p>
      <button onClick={refetch} disabled={isFetching}>
        {isFetching ? 'Refreshing…' : 'Refresh forecast'}
      </button>{' '}
      <Link to="/">Back to the cities</Link>
    </>
  )
}
