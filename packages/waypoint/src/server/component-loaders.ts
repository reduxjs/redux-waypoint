import type { StandardSchemaV1 } from '@standard-schema/spec'

import type { LoaderArgs, PendingProps } from '../modules/module-types'
import type { ObservedRecord } from '../modules/promise-reader'
import type { ModuleSelector } from '../modules/selection'
import type { DocumentState, DocumentStore } from '../store'

import { parseComponentInputs } from '../modules/component-inputs'
import { InvalidComponentProps } from '../modules/component-protocol'
import { createPromiseReader } from '../modules/promise-reader'
import { startModuleLoader } from './load-module'
import { ModuleSelection } from './module-selection'

type Props = Record<string, unknown>
type ComponentInputs = PendingProps & { props: Props }

export interface ComponentDataModule {
  loader?: (args: LoaderArgs<unknown, DocumentStore, Props>) => unknown
  select?: ModuleSelector<DocumentState, ComponentInputs>
  /** Lets the browser load the component. Its loader runs only for caller props that pass this schema. */
  props?: StandardSchemaV1
}

/**
 * Check the caller's props, then start the loader with them. The schema only admits props: the loader, selector and
 * views all receive the same caller props, so a loader and a selector never disagree about a value or a query key. A
 * synchronous schema keeps a synchronous loader synchronous.
 */
function startComponentLoader(
  file: string,
  module: ComponentDataModule,
  args: LoaderArgs<unknown, DocumentStore, Props>,
  reader: ReturnType<typeof createPromiseReader>,
  recordKey: string,
): ObservedRecord | Promise<ObservedRecord> {
  const start = () => startModuleLoader(file, module.loader, args, reader, recordKey)
  if (!module.props) return start()

  function admit(result: StandardSchemaV1.Result<unknown>) {
    if (result.issues) throw new InvalidComponentProps(`Managed component "${file}" received props its schema rejects.`)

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
 */
export function componentLoaders(
  loaderArgs: Pick<LoaderArgs<unknown, DocumentStore>, 'request' | 'store' | 'context'>,
  rawInputs: PendingProps,
  signal: AbortSignal,
  reader = createPromiseReader(),
) {
  const records = new Map<string, ObservedRecord | Promise<ObservedRecord>>()

  return (file: string, module: ComponentDataModule, caller: string) => {
    signal.throwIfAborted()

    const recordKey = JSON.stringify([file, caller])
    const props = parseComponentInputs(caller)
    const inputs = { ...rawInputs, props }

    let record = records.get(recordKey)
    if (!record) {
      record = startComponentLoader(file, module, { ...loaderArgs, ...inputs }, reader, recordKey)

      // Handle a rejection even if nothing ever renders this component's result.
      if (record instanceof Promise) void record.catch(() => {})

      records.set(recordKey, record)
    }

    const selectionContext = { file, producer: recordKey, store: loaderArgs.store, inputs, reader, signal }
    return new ModuleSelection(record, module.select, selectionContext)
  }
}
