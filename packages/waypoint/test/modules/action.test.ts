import { describe, expect, test } from 'vitest'
import { z } from 'zod'

import { action } from '../../src'

describe('an action’s preserved fields', () => {
  test('are a frozen copy of the names it declares', () => {
    const names: ('name' | 'password')[] = ['name']
    const rename = action({
      input: z.object({ name: z.string(), password: z.string() }),
      preserve: names,
      handler() {},
    })

    names.push('password')

    expect(rename.preserve).toEqual(['name'])
    expect(Object.isFrozen(rename.preserve)).toBe(true)
  })

  test('are none unless the action names them', () => {
    expect(action({ input: z.object({ name: z.string() }), handler() {} }).preserve).toEqual([])
  })

  test.each([
    ['a single name', 'name'],
    ['a name that isn’t a string', [1]],
    ['every field', true],
  ])('must be an array of field names, not %s', (_case, preserve) => {
    const declaration = { input: z.object({ name: z.string() }), preserve, handler() {} }

    expect(() => action(declaration as never)).toThrow('An action’s preserve option must be an array of field names.')
  })
})

describe('an action’s revalidate option', () => {
  test('defaults to true and keeps the declared value', () => {
    const input = z.object({ name: z.string() })

    expect(action({ input, handler() {} }).revalidate).toBe(true)
    expect(action({ input, revalidate: true, handler() {} }).revalidate).toBe(true)
    expect(action({ input, revalidate: false, handler() {} }).revalidate).toBe(false)
  })

  test.each([
    ['a policy name', 'none'],
    ['a number', 0],
  ])('must be true or false, not %s', (_case, revalidate) => {
    const declaration = { input: z.object({ name: z.string() }), revalidate, handler() {} }

    expect(() => action(declaration as never)).toThrow('An action’s revalidate option must be true or false.')
  })
})

test('an action without input rejects preserved field names and malformed explicit schemas', () => {
  expect(() => action({ preserve: ['name'], handler() {} } as never)).toThrow(/no fields to preserve/)
  for (const input of [
    null,
    undefined,
    {},
    false,
    { '~standard': { version: 2, validate() {} } },
    { '~standard': { version: 1 } },
  ]) {
    expect(() => action({ input, handler() {} } as never)).toThrow(/must be a Standard Schema/)
  }
})

test('an action accepts a callable Standard Schema at declaration', () => {
  const schema = Object.assign(() => {}, { '~standard': z.string()['~standard'] })
  expect(action({ input: schema, handler: (value) => value }).input).toBe(schema)
})
