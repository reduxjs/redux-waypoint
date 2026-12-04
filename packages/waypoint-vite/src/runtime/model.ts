import type { ErrorProps } from '@reduxjs/waypoint'
import type { DocumentState, DocumentStore } from '@reduxjs/waypoint/internal/hydration'
import type { ModuleSelector, ParsedInputs } from '@reduxjs/waypoint/internal/selection'
import type { ReactNode } from 'react'

export type { DocumentState, DocumentStore } from '@reduxjs/waypoint/internal/hydration'

export type BrowserSelector = ModuleSelector<DocumentState>
export type ClientViews = ReadonlyMap<string, { select?: BrowserSelector }>

export type StoreFactory = (route: DocumentState['waypoint'], snapshot?: DocumentState) => DocumentStore

/** The media type of Flight responses, also sent as the Accept header of a navigation request. */
export const flightType = 'text/x-component'

/** Application slices that changed on the server, keyed by slice name. */
export type SliceChanges = Record<string, unknown>

export type DocumentContent = {
  root: ReactNode
  components?: ReadableStream<ComponentFrame>
  snapshot: Promise<DocumentState>
}

export type FlightDocument = DocumentContent & Pick<FlightDelivery, 'updates'>

export type FlightDestination = {
  root: ReactNode
  route: DocumentState['waypoint']
  changes: SliceChanges
  /** Flight resolves the shell's client references before releasing the destination model. */
  modules: readonly unknown[]
}

/** Content completion bounds the server store subscription. Both streams travel in one Flight response. */
export type FlightDelivery = {
  content: ReadableStream<Uint8Array>
  updates: ReadableStream<SliceChanges>
}

export type Slot = 'view' | 'pending'
export type DocumentSlot = { id: number; slot: Slot; result: Promise<ReactNode> }

export type ComponentFrame = { position: string; content: ReactNode }
export type RenderComponent = (file: string, caller: string) => ReactNode

/** SSR reports which Flight slots React reached. These callbacks stay on the server. */
export interface ServerSlots {
  reachComponent(position: string, file: string, caller: string): void
  request(id: number, slot: Slot): void
  acknowledge(id: number, slot: Slot): void
}

type RenderHtmlOptions = {
  slots: ServerSlots
  signal: AbortSignal
  onError(error: unknown): void
  onAllReady(): void
}

/** The SSR entry consumes Flight and reports when React has finished choosing views. */
export type RenderHtml = (
  flight: ReadableStream<Uint8Array>,
  options: RenderHtmlOptions,
) => Promise<ReadableStream<Uint8Array>>

type FlightRecordEntry = readonly [PropertyKey, unknown]

/** A record's own top-level fields, carried explicitly so Flight cannot drop or reject any of them. */
export type FlightRecord = { entries: FlightRecordEntry[]; nullPrototype: boolean }

type FlightRecordEncoder = ReturnType<typeof createFlightRecordEncoder>
type FlightRecordDecoder = ReturnType<typeof createFlightRecordDecoder>

/** Every own property of a record, including symbol and non-enumerable keys, as entries. */
function ownEntries(raw: object): FlightRecordEntry[] {
  return Reflect.ownKeys(raw).map((key) => [key, Reflect.get(raw, key)])
}

/**
 * Preserve shared record identities within a Flight payload. The producer supplies observed
 * loader entries lazily so packing never needs to read a loader getter a second time.
 */
export function createFlightRecordEncoder() {
  const records = new WeakMap<object, FlightRecord>()

  /** Encode a record's top-level fields once, returning that same encoding whenever the record recurs. */
  return function encodeRecord(raw: object, readEntries: () => FlightRecordEntry[] = () => ownEntries(raw)) {
    let encoded = records.get(raw)

    if (!encoded) {
      // Flight drops own __proto__ and undefined properties and rejects null prototypes.
      // Encode only the top-level keys explicitly. Values and their identity belong to Flight.
      encoded = { entries: readEntries(), nullPrototype: Object.getPrototypeOf(raw) === null }
      records.set(raw, encoded)
    }

    return encoded
  }
}

/** Rebuild encoded records, preserving their shared identities and null prototypes. */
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

/** Whether a value is an object with a null or `Object.prototype` prototype. */
function isPlainRecord(value: unknown): value is object {
  if (value === null || typeof value !== 'object') return false

  const prototype = Object.getPrototypeOf(value)
  return prototype === null || prototype === Object.prototype
}

/**
 * Raw URL dictionaries have no prototype. Use the same record encoding for plain schema
 * outputs, including own undefined fields. Other transformed values travel through native Flight.
 */
export function encodeRouteInputs(inputs: ParsedInputs, encodeRecord: FlightRecordEncoder): FlightInputs {
  /** Encode a plain record as explicit entries and leave any other value to Flight. */
  const encode = (value: unknown): FlightInput => (isPlainRecord(value) ? { record: encodeRecord(value) } : { value })

  return { params: encode(inputs.params), search: encode(inputs.search) }
}

/** Restore the route params and search inputs that `encodeRouteInputs` sent through Flight. */
export function decodeRouteInputs(inputs: FlightInputs, decodeRecord: FlightRecordDecoder): ParsedInputs {
  /** Decode an encoded record, or return a value Flight carried natively. */
  const decode = (input: FlightInput) => ('record' in input ? decodeRecord(input.record) : input.value)

  return { params: decode(inputs.params), search: decode(inputs.search) }
}

/** The error payload visible to route and managed component Error views in both rendering environments. */
export function publicModuleError(forComponent = false): ErrorProps['error'] {
  return { message: forComponent ? 'Unable to load this component.' : 'Unable to load this route.' }
}
