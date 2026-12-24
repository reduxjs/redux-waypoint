import type { AppState, AppStore } from '../store'

import { Link } from '@reduxjs/waypoint'

import { weatherApi } from '../weather-api'

/** Run the query on the server. Waypoint sends its result to the browser's RTK Query cache. */
export function loader({ store }: Route.LoaderArgs<AppStore>) {
  const request = store.dispatch(weatherApi.endpoints.getCities.initiate())

  return { citiesLoaded: request.then(() => {}) }
}

/** Wait for the query, then read its result from the cache with the endpoint's own selector. */
export function select(state: AppState, { loaderData, read }: Route.SelectArgs) {
  read(loaderData.citiesLoaded)

  return { cities: weatherApi.endpoints.getCities.select()(state).data ?? [] }
}

export default function Cities({ data }: Route.Props) {
  return (
    <>
      <h2>Choose a city</h2>
      <ul>
        {data.cities.map((city) => (
          <li key={city.id}>
            <Link to="/cities/:cityId" params={{ cityId: city.id }}>
              {city.name}
            </Link>
          </li>
        ))}
      </ul>
    </>
  )
}
