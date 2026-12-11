import type { StandardSchemaV1 } from '@standard-schema/spec'

/** Both object and callable schemas expose the validator on their Standard Schema V1 metadata. */
export function isStandardSchema(value: unknown): value is StandardSchemaV1 {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return false

  const standard: unknown = Reflect.get(value, '~standard')
  return (
    standard !== null &&
    (typeof standard === 'object' || typeof standard === 'function') &&
    Reflect.get(standard, 'version') === 1 &&
    typeof Reflect.get(standard, 'validate') === 'function'
  )
}
