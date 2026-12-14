import type { ComponentLoaderArgs, LoaderArgs, UrlInputs } from '../modules/module-types'
import type { ObservedRecord } from '../modules/promise-reader'
import type { ModuleSelector } from '../modules/selection-observer'
import type { DocumentState, DocumentStore } from '../store'

import { componentResultKey, parseComponentInputs } from '../modules/component-inputs'
import { createPromiseReader } from '../modules/promise-reader'
import { startModuleLoader } from './loader-execution'
import { ModuleSelection } from './selection-readiness'

type Props = Record<string, unknown>
type ComponentInputs = UrlInputs & { props: Props }

export interface ComponentDataModule {
  loader?: (args: ComponentLoaderArgs<Props, DocumentStore>) => unknown
  select?: ModuleSelector<DocumentState, ComponentInputs>
}

/**
 * Cache loader results for this response by filename and normalized caller props. Rendering the same component
 * twice with equivalent props runs the loader once. Each occurrence still has its own selection.
 *
 * A component reached after `selectionSignal` aborts never starts its loader.
 */
export function componentLoaders(
  loaderArgs: Pick<LoaderArgs<DocumentStore>, 'request' | 'store' | 'context'>,
  rawInputs: UrlInputs,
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
      record = startModuleLoader(file, module.loader, { ...loaderArgs, ...inputs }, reader, recordKey)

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
