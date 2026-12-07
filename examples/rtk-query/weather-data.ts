/**
 * Sample weather data, so the example runs without a weather service or an API key. A real application would call a
 * weather API from the RTK Query endpoints in `weather-api.ts` instead.
 */
export type City = { id: string; name: string }

export type Day = { day: string; highC: number; lowC: number; summary: string }

export type Forecast = { cityId: string; cityName: string; days: Day[]; checkedAt: string }

export const cities: City[] = [
  { id: 'lisbon', name: 'Lisbon' },
  { id: 'oslo', name: 'Oslo' },
  { id: 'nairobi', name: 'Nairobi' },
]

const days: Record<string, Day[]> = {
  lisbon: [
    { day: 'Monday', highC: 19, lowC: 12, summary: 'Sunny' },
    { day: 'Tuesday', highC: 18, lowC: 13, summary: 'Light breeze' },
    { day: 'Wednesday', highC: 16, lowC: 11, summary: 'Showers' },
  ],
  oslo: [
    { day: 'Monday', highC: 3, lowC: -4, summary: 'Snow' },
    { day: 'Tuesday', highC: 1, lowC: -6, summary: 'Clear and cold' },
    { day: 'Wednesday', highC: 2, lowC: -3, summary: 'Cloudy' },
  ],
  nairobi: [
    { day: 'Monday', highC: 25, lowC: 14, summary: 'Partly cloudy' },
    { day: 'Tuesday', highC: 26, lowC: 15, summary: 'Sunny' },
    { day: 'Wednesday', highC: 23, lowC: 15, summary: 'Thunderstorms' },
  ],
}

/** Answer like a weather service would, stamping each answer with the time it was checked. */
export function readForecast(cityId: string): Forecast | undefined {
  const city = cities.find((city) => city.id === cityId)
  const forecast = days[cityId]

  return city && forecast && { cityId, cityName: city.name, days: forecast, checkedAt: new Date().toISOString() }
}
