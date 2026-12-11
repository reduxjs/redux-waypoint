import type { StandardSchemaV1 } from '@standard-schema/spec'

import type { LoaderArgs, PendingProps } from '../modules/module-types'
import type { ObservedRecord } from '../modules/promise-reader'
import type { ModuleSelector } from '../modules/selection-observer'
import type { DocumentState, DocumentStore } from '../store'

import { componentResultKey, parseComponentInputs, serializeComponentInputs } from '../modules/component-inputs'
import { InvalidComponentProps } from '../modules/component-protocol'
import { createPromiseReader } from '../modules/promise-reader'
import { startModuleLoader } from './loader-execution'
import { ModuleSelection } from './selection-readiness'

type Props = Record<string, unknown>
type ComponentInputs = PendingProps & { props: Props }

export interface ComponentDataModule {
  loader?: (args: LoaderArgs<unknown, DocumentStore, Props>) => unknown
  select?: ModuleSelector<DocumentState, ComponentInputs>
  /**
   * Lets the browser load the component. Its loader runs only for caller props that this schema accepts without
   * changing them, and only if the response is still selecting views when the schema decides.
   */
  props?: StandardSchemaV1
}

/**
 * A schema can coerce, transform, strip or add fields and still report success. Compare its output as the JSON that
 * serializeComponentInputs writes for the caller's props, so key order, undefined fields and `-0` aren't changes. An
 * output that isn't a JSON record never matches.
 */
function isUnchangedProps(output: unknown, caller: string) {
  if (typeof output !== 'object' || output === null) return false

  try {
    return serializeComponentInputs(output as Props) === caller
  } catch {
    return false
  }
}

/** Where a component's loader record lives in this response, and when the response stops selecting views. */
type RecordContext = {
  reader: ReturnType<typeof createPromiseReader>
  recordKey: string
  selectionSignal: AbortSignal
}

/**
 * Check the caller's props, then start the loader with them. The schema may reject props but not change them, so its
 * output must serialize to the caller's normalized props. The loader, selector and views all receive the caller's
 * props, so they never disagree about a value or a query key, and every value they read is one the schema accepted as
 * it was. A synchronous schema keeps a synchronous loader synchronous.
 *
 * An asynchronous schema can finish after the response stops selecting views. By then nothing can read a new
 * loader record and the store may have released its queries.
 */
function startComponentLoader(
  file: string,
  module: ComponentDataModule,
  args: LoaderArgs<unknown, DocumentStore, Props>,
  caller: string,
  { reader, recordKey, selectionSignal }: RecordContext,
): ObservedRecord | Promise<ObservedRecord> {
  const start = () => startModuleLoader(file, module.loader, args, reader, recordKey)
  if (!module.props) return start()

  function admit(result: StandardSchemaV1.Result<unknown>) {
    // An abandoned selection should not report a props error.
    selectionSignal.throwIfAborted()
    if (result.issues) throw new InvalidComponentProps(`Managed component "${file}" received props its schema rejects.`)
    if (!isUnchangedProps(result.value, caller)) {
      throw new InvalidComponentProps(`The props schema of managed component "${file}" changed the props it accepted.`)
    }

    return start()
  }

  try {
    const validation = module.props['~standard'].validate(args.props)
    return validation instanceof Promise ? validation.then(admit) : admit(validation)
  } catch (error) {
    return Promise.reject(error)
  }
}

/**
 * Cache loader results for this response by filename and normalized caller props. Rendering the same component
 * twice with equivalent props runs the loader once. Each occurrence still has its own selection.
 *
 * A component reached or admitted after `selectionSignal` aborts never starts its loader.
 */
export function componentLoaders(
  loaderArgs: Pick<LoaderArgs<unknown, DocumentStore>, 'request' | 'store' | 'context'>,
  rawInputs: PendingProps,
  selectionSignal: AbortSignal,
  reader = createPromiseReader(),
) {
  const records = new Map<string, ObservedRecord | Promise<ObservedRecord>>()

  return (file: string, module: ComponentDataModule, caller: string) => {
    selectionSignal.throwIfAborted()

    const recordKey = componentResultKey(file, caller)
    const props = parseComponentInputs(caller)
    const inputs = { ...rawInputs, props }

    let record = records.get(recordKey)
    if (!record) {
      record = startComponentLoader(file, module, { ...loaderArgs, ...inputs }, caller, {
        reader,
        recordKey,
        selectionSignal,
      })

      // Handle a rejection even if nothing ever renders this component's result.
      if (record instanceof Promise) void record.catch(() => {})

      records.set(recordKey, record)
    }

    const selectionContext = {
      file,
      producer: recordKey,
      store: loaderArgs.store,
      inputs,
      reader,
      signal: selectionSignal,
    }
    return new ModuleSelection(record, module.select, selectionContext)
  }
}
