import type { ResponseRecord } from '@reduxjs/waypoint'

import type { Equal, Expect } from '../assert.js'
import type { LocalSelection as PriceSelection } from './components/price.js'
import type { default as Report, LocalSelection as ReportSelection } from './routes/report.js'

import { action } from '@reduxjs/waypoint'

import Price from './components/price.js'

// @ts-expect-error A component loader cannot use a route response.
export type ComponentResponse = Component.Props<() => ResponseRecord<{ title: string }>>['data']['title']

export type RawReport = Expect<
  Equal<ReportSelection['loaderData']['report'], Promise<{ title: string; count: Promise<number> }>>
>
export type PriceInput = Expect<Equal<PriceSelection['props'], { amount: number }>>
export type PriceField = Expect<Equal<PriceSelection['loaderData']['price'], Promise<string>>>
export type PriceData = Expect<Equal<Parameters<typeof Price>[0]['data'], { price: string }>>
export type ReportTitle = Expect<Equal<Parameters<typeof Report>[0]['data']['report']['title'], string>>

void (<Price amount={1} />)
// @ts-expect-error The explicit loader carries its caller inputs with and without waypoint.d.ts.
void (<Price />)

// A local export shape can include a selector and actions without importing the current module.
function loader() {
  return { title: Promise.resolve('Report') }
}

function select(_state: unknown, { read, loaderData }: Route.SelectArgs<typeof loader>) {
  return { heading: read(loaderData.title) }
}

const actions = { refresh: action({ handler() {} }) }

type LocalProps = Route.Props<{ loader: typeof loader; select: typeof select; actions: typeof actions }>

export type Heading = Expect<Equal<LocalProps['data'], { heading: string }>>

export function refresh({ actions }: LocalProps) {
  return actions.refresh()
}
