import type { ErrorProps } from '@reduxjs/waypoint'
import type { DocumentState, DocumentStore } from '@reduxjs/waypoint/internal/hydration'
import type { ModuleSelector, ParsedInputs } from '@reduxjs/waypoint/internal/selection'
import type { ReactNode } from 'react'

export type { DocumentState, DocumentStore } from '@reduxjs/waypoint/internal/hydration'

export type BrowserSelector = ModuleSelector<DocumentState>
export type ClientViews = ReadonlyMap<string, { select?: BrowserSelector }>

export type StoreFactory = (route: DocumentState['waypoint'], snapshot?: DocumentState) => DocumentStore

export type DocumentContent = {
  root: ReactNode
  components?: ReadableStream<ComponentFrame>
  snapshot: Promise<DocumentState>
}

export type FlightDocument = DocumentContent & Pick<FlightDelivery, 'updates'>

export const flightType = 'text/x-component'

export type FlightDestination = {
  root: ReactNode
  route: DocumentState['waypoint']
  changes: Record<string, unknown>
  /** Flight resolves the shell's client references before releasing the destination model. */
  modules: readonly unknown[]
}

/** Content completion bounds the server store subscription. Both streams travel in one Flight response. */
export type FlightDelivery = {
  content: ReadableStream<Uint8Array>
  updates: ReadableStream<Record<string, unknown>>
}

export type Slot = 'view' | 'pending'
export type DocumentSlot = { id: number; slot: Slot; result: Promise<ReactNode> }

/** SSR reports which Flight slots React reached. These callbacks stay on the server. */
export type ComponentFrame = { position: string; content: ReactNode }
export type RenderComponent = (file: string, caller: string) => ReactNode

export interface ServerSlots {
  reachComponent(position: string, file: string, caller: string): void
  request(id: number, slot: Slot): void
  acknowledge(id: number, slot: Slot): void
}

/** The SSR entry consumes Flight and reports when React has finished choosing views. */
export type RenderHtml = (
  flight: ReadableStream<Uint8Array>,
  options: { slots: ServerSlots; signal: AbortSignal; onError(error: unknown): void; onAllReady(): void },
) => Promise<ReadableStream<Uint8Array>>

export type FlightRecord = { entries: (readonly [PropertyKey, unknown])[]; nullPrototype: boolean }

/** Preserve shared record identities within a Flight payload. The producer supplies observed
 * loader entries lazily so packing never needs to read a loader getter a second time.
 */
export function createFlightRecordEncoder() {
  const records = new WeakMap<object, FlightRecord>()
  return function encodeRecord(
    raw: object,
    fields: () => FlightRecord['entries'] = () => Reflect.ownKeys(raw).map((key) => [key, Reflect.get(raw, key)]),
  ) {
    let encoded = records.get(raw)

    if (!encoded) {
      // Flight drops own __proto__ and undefined properties and rejects null prototypes.
      // Encode only the top-level keys explicitly. Values and their identity belong to Flight.
      encoded = { entries: fields(), nullPrototype: Object.getPrototypeOf(raw) === null }
      records.set(raw, encoded)
    }

    return encoded
  }
}

export function createFlightRecordDecoder() {
  const records = new WeakMap<FlightRecord, Record<string, unknown>>()

  return (encoded: FlightRecord) => {
    let fields = records.get(encoded)

    if (!fields) {
      fields = Object.fromEntries(encoded.entries)
      if (encoded.nullPrototype) Object.setPrototypeOf(fields, null)
      records.set(encoded, fields)
    }

    return fields
  }
}

type FlightInput = { record: FlightRecord } | { value: unknown }
export type FlightInputs = { params: FlightInput; search: FlightInput }

/** Raw URL dictionaries have no prototype. Use the same record encoding for plain schema
 * outputs, including own undefined fields. Other transformed values travel through native Flight.
 */
export function encodeRouteInputs(
  inputs: ParsedInputs,
  encodeRecord: ReturnType<typeof createFlightRecordEncoder>,
): FlightInputs {
  function encode(value: unknown): FlightInput {
    if (value !== null && typeof value === 'object') {
      const proto = Object.getPrototypeOf(value)
      if (proto === null || proto === Object.prototype) {
        return {
          record: encodeRecord(value),
        }
      }
    }
    return { value }
  }
  return { params: encode(inputs.params), search: encode(inputs.search) }
}

export function decodeRouteInputs(
  inputs: FlightInputs,
  decodeRecord: ReturnType<typeof createFlightRecordDecoder>,
): ParsedInputs {
  const decode = (input: FlightInput) => ('record' in input ? decodeRecord(input.record) : input.value)
  return { params: decode(inputs.params), search: decode(inputs.search) }
}

/** This is the error payload visible to route components in both rendering environments. */
export function publicModuleError(component = false): ErrorProps['error'] {
  return { message: component ? 'Unable to load this component.' : 'Unable to load this route.' }
}
