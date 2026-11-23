import { expectTypeOf, test } from 'vitest'

import type { scaffold } from '../src/index.js'

test('the scaffold preserves its inferred literal type', () => {
  expectTypeOf<typeof scaffold>().toEqualTypeOf<true>()
})
