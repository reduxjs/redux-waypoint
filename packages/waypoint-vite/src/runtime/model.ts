import type { DocumentAttributes, ErrorBoundaryProps, RequestContext } from '@reduxjs/waypoint'
import type { DocumentState, DocumentStore, QueryChanges, StateChanges } from '@reduxjs/waypoint/internal/hydration'
import type { ModuleSelector, ParsedInputs } from '@reduxjs/waypoint/internal/selection'
import type { ReactNode } from 'react'

export type { DocumentState, DocumentStore, StateChanges } from '@reduxjs/waypoint/internal/hydration'

export type BrowserSelector = ModuleSelector<DocumentState>
export type ClientViews = ReadonlyMap<string, { select?: BrowserSelector }>

/** Only the RSC request store receives the request context. SSR and browser stores restore a snapshot without it. */
export type StoreFactory = (
  route: DocumentState['waypoint'],
  snapshot?: DocumentState,
  context?: RequestContext,
) => DocumentStore

/** Navigation asks for Flight with this Accept value. The server uses it as the response Content-Type. */
export const flightType = 'text/x-component'

/** A navigation that refreshes the page it shows sends this header with the value `1`. */
export const revalidateHeader = 'X-Waypoint-Revalidate'

/** Hand this URL to the browser when Flight cannot present its response or follow its redirect. */
export class DocumentRequired extends Error {
  constructor(
    message?: string,
    readonly url?: URL,
  ) {
    super(message)
  }
}

/**
 * The first server state of a document, which initializes the browser store. `state` has no RTK Query API slices.
 * Their settled entries are in `queries`.
 */
export type DocumentSnapshot = { state: DocumentState; queries?: QueryChanges }

export type DocumentContent = {
  attributes?: DocumentAttributes
  root: ReactNode
  components?: ReadableStream<ComponentFrame>
  snapshot: Promise<DocumentSnapshot>
}

export type FlightDocument = DocumentContent & Pick<FlightDelivery, 'updates'>

/**
 * A refresh commits the state used to discover its component frames, together with its net loader changes. `state`
 * has no RTK Query API slices, since the browser keeps its own.
 */
export type RefreshCheckpoint = { state: DocumentState; changes: StateChanges }

/**
 * What the browser needs before it renders a destination's shell. SSR has rendered everything above the destination's
 * first Pending or Suspense boundary, or has stopped early. `through` counts the update frames the server sent before
 * then. `modules` lists the client references sent and `componentFrames` the frame keys SSR read by that point.
 */
export type DestinationShell = { through: number; modules: readonly string[]; componentFrames: readonly string[] }

export type FlightDestination = {
  /** Settles once SSR has rendered the destination's shell, so React can render it in the browser without suspending. */
  shell: Promise<DestinationShell>
  /** Refreshes wait for the reached tree to render successfully before replacing the current page. */
  refreshCheckpoint?: Promise<RefreshCheckpoint | null>
  root: ReactNode
  components?: ReadableStream<ComponentFrame>
  /**
   * Components a refresh names because the page shows them, though the route tree may not render them. Only SSR
   * discovery renders this. The browser renders each component where the page shows it.
   */
  shown?: ReactNode
  route: DocumentState['waypoint']
  changes: StateChanges
}

/** A component the browser asked for. Its view waits for the update frames sent ahead of it, like a page's. */
export type ComponentContent = { component: ReactNode }

/** A component response, decoded. Its views wait for `updates` to apply the frames sent ahead of them. */
export type LoadedComponent = { content: ReactNode; updates: { reached(position: number): Promise<void> | undefined } }

/** One request for a component and its caller props. Every render of that pair reads the same promise. */
export type ComponentEntry = { id: number; loaded: Promise<LoadedComponent> }

/** The browser's requests for the components that a delivery's server render didn't reach. */
export interface ComponentLoads {
  load(file: string, caller: string): ComponentEntry
  /** Load the component again if `failed` is still its current request. */
  retry(file: string, caller: string, failed: ComponentEntry): void
  /** A retry notifies every occurrence, so they all read the new request. */
  subscribe(listener: () => void): () => void
  getVersion(): number
}

/** Content completion bounds the server store subscription. Both streams travel in one Flight response. */
export type FlightDelivery = {
  content: ReadableStream<Uint8Array>
  updates: ReadableStream<StateChanges>
}

export type Slot = 'view' | 'pending'
export type DocumentSlot = { id: number; slot: Slot; result: Promise<ReactNode> }

export type ComponentFrame = { key: string; content: ReactNode }
export type RenderComponent = (file: string, caller: string) => ReactNode

/** SSR reports which Flight slots React reached. These callbacks stay on the server. */
export interface ServerSlots {
  reachComponent(position: string, file: string, caller: string): void
  request(id: number, slot: Slot): void
  acknowledge(id: number, slot: Slot): void
}

type RenderCallbacks = {
  signal: AbortSignal
  onError(error: unknown): void
  onAllReady(): void
}

export type ComponentDiscovery = RenderCallbacks & {
  store: DocumentStore
  reachComponent: ServerSlots['reachComponent']
  usedComponentFrame(key: string): void
  reportPresentationFailure(): void
}

/**
 * A document streams by default. A `complete` document waits for all of its content and inlines it, so it needs no
 * script to show what streams in later.
 */
type DocumentRendering = RenderCallbacks & { slots: ServerSlots; complete: boolean; nonce?: string | undefined }

type RenderHtmlOptions = DocumentRendering | ComponentDiscovery

/** The SSR entry consumes Flight and reports when React has finished choosing views. */
export type RenderHtml = (
  flight: ReadableStream<Uint8Array>,
  options: RenderHtmlOptions,
) => Promise<ReadableStream<Uint8Array>>

type FlightRecordEntry = readonly [PropertyKey, unknown]

/** Send top-level entries explicitly so Flight preserves null prototypes and fields whose value is undefined. */
export type FlightRecord = { entries: FlightRecordEntry[]; nullPrototype: boolean }

type FlightRecordEncoder = ReturnType<typeof createFlightRecordEncoder>
type FlightRecordDecoder = ReturnType<typeof createFlightRecordDecoder>

/** Include symbol keys and non-enumerable properties when reading the record. */
function ownEntries(raw: object): FlightRecordEntry[] {
  return Reflect.ownKeys(raw).map((key) => [key, Reflect.get(raw, key)])
}

/**
 * Preserve shared record identities within a Flight payload. The producer supplies observed
 * loader entries lazily so packing never needs to read a loader getter a second time.
 */
export function createFlightRecordEncoder() {
  const records = new WeakMap<object, FlightRecord>()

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

/** Decode a shared record once so each reference gets the same object. Restore its null prototype if it had one. */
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
  const encode = (value: unknown): FlightInput => (isPlainRecord(value) ? { record: encodeRecord(value) } : { value })

  return { params: encode(inputs.params), search: encode(inputs.search) }
}

/** Decode the inputs once the server has validated the route's params and search fields. */
export function decodeRouteInputs(inputs: FlightInputs, decodeRecord: FlightRecordDecoder): ParsedInputs {
  const decode = (input: FlightInput) => ('record' in input ? decodeRecord(input.record) : input.value)

  return { params: decode(inputs.params), search: decode(inputs.search) }
}

/** Show a generic route or component error. Details from the server stay out of the rendered message. */
export function publicModuleError(forComponent = false): ErrorBoundaryProps['error'] {
  return { message: forComponent ? 'Unable to load this component.' : 'Unable to load this route.' }
}
