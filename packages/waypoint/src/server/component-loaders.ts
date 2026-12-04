import type { LoaderArgs, PendingProps } from '../modules/module-types'
import type { ObservedRecord } from '../modules/promise-reader'
import type { ModuleSelector } from '../modules/selection'
import type { DocumentState, DocumentStore } from '../store'

import { parseComponentInputs } from '../modules/component-inputs'
import { createPromiseReader } from '../modules/promise-reader'
import { startModuleLoader } from './load-module'
import { ModuleSelection } from './module-selection'

type Props = Record<string, unknown>
type ComponentInputs = PendingProps & { props: Props }

export interface ComponentDataModule {
  loader?: (args: LoaderArgs<unknown, DocumentStore, Props>) => unknown
  select?: ModuleSelector<DocumentState, ComponentInputs>
}

/**
 * One cache per response. Positions reached with equivalent caller inputs share an observed
 * loader record, but each position follows its own selection. `caller` is the canonical
 * serialization of the props passed at that position.
 */
export function componentLoaders(request: Request, store: DocumentStore, rawInputs: PendingProps, signal: AbortSignal) {
  const records = new Map<string, ObservedRecord | Promise<ObservedRecord>>()
  const reader = createPromiseReader()

  return (file: string, module: ComponentDataModule, caller: string) => {
    signal.throwIfAborted()

    const recordKey = JSON.stringify([file, caller])
    const props = parseComponentInputs(caller)
    const inputs = { ...rawInputs, props }

    let record = records.get(recordKey)
    if (!record) {
      record = startModuleLoader(file, module.loader, { request, store, ...inputs }, reader)

      // Observe a rejection now in case no selection ever reads this record.
      if (record instanceof Promise) void record.catch(() => {})

      records.set(recordKey, record)
    }

    return new ModuleSelection(record, module.select, { file, store, inputs, reader, signal })
  }
}
