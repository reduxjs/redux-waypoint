import { describe, expect, test } from 'vitest'

import { action } from '../../src'

test.each([{}, undefined, null])('rejects an obsolete input option at declaration time (%j)', (input) => {
  const declaration = { input, handler() {} }

  expect(() => action(declaration as never)).toThrow(
    new TypeError('Action input schemas are no longer supported. Validate input inside the handler.'),
  )
})

describe('an action’s preserved fields', () => {
  test('are a frozen copy of the names it declares', () => {
    const names: ('name' | 'password')[] = ['name']
    const rename = action({
      preserve: names,
      handler(_input: { name: string; password: string }) {},
    })

    names.push('password')

    expect(rename.preserve).toEqual(['name'])
    expect(Object.isFrozen(rename.preserve)).toBe(true)
  })

  test('are none unless the action names them', () => {
    expect(action({ handler() {} }).preserve).toEqual([])
  })

  test.each([
    ['a single name', 'name'],
    ['a name that isn’t a string', [1]],
    ['every field', true],
  ])('must be an array of field names, not %s', (_case, preserve) => {
    const declaration = { preserve, handler() {} }

    expect(() => action(declaration as never)).toThrow('An action’s preserve option must be an array of field names.')
  })
})

describe('an action’s revalidate option', () => {
  test('defaults to true and keeps the declared value', () => {
    expect(action({ handler() {} }).revalidate).toBe(true)
    expect(action({ revalidate: true, handler() {} }).revalidate).toBe(true)
    expect(action({ revalidate: false, handler() {} }).revalidate).toBe(false)
  })

  test.each([
    ['a policy name', 'none'],
    ['a number', 0],
  ])('must be true or false, not %s', (_case, revalidate) => {
    const declaration = { revalidate, handler() {} }

    expect(() => action(declaration as never)).toThrow('An action’s revalidate option must be true or false.')
  })
})
