import { expect, test } from 'vitest'

import { scaffold } from '../src/index.js'

test('the scaffold loads', () => {
  expect(scaffold).toBe(true)
})
