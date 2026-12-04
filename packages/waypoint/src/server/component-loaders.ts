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

/** One cache per response. Only the observed loader record is shared. Each reached
 * position follows its own selection, even when another position uses identical inputs.
 */
export function componentLoaders(request: Request, store: DocumentStore, raw: PendingProps, signal: AbortSignal) {
  const records = new Map<string, ObservedRecord | Promise<ObservedRecord>>()
  const reader = createPromiseReader()

  return (file: string, module: ComponentDataModule, caller: string) => {
    signal.throwIfAborted()

    const key = JSON.stringify([file, caller])
    const props = parseComponentInputs(caller)
    const inputs = { ...raw, props }

    let record = records.get(key)
    if (!record) {
      record = startModuleLoader(file, module.loader, { request, store, ...inputs }, reader)
      if (record instanceof Promise) void record.catch(() => {})

      records.set(key, record)
    }

    return new ModuleSelection(record, module.select, { file, store, inputs, reader, signal })
  }
}
