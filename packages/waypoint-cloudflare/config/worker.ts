import type { ParsedBuildOutputWorkerConfig } from '@cloudflare/config'

// Give recursive JSON values a local name so declaration emit doesn't need Zod's internal JSON alias.
type Json = string | number | boolean | null | Json[] | { [key: string]: Json }

/** Expand named Cloudflare types into their data fields before they cross into the Node project. */
type ConfigData<T> = T extends { type: 'json'; value: Json }
  ? { type: 'json'; value: Json }
  : T extends object
    ? { [K in keyof T]: ConfigData<T[K]> }
    : T

// This project emits declarations only. A direct type alias would keep the import of Cloudflare's
// Worker globals. Let TypeScript infer the fields and check them against the Build Output schema.
declare const shape: ConfigData<ParsedBuildOutputWorkerConfig>
const workerConfig = shape satisfies ParsedBuildOutputWorkerConfig

export type WorkerConfig = typeof workerConfig
