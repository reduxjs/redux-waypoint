import { expect, test } from 'vitest'

import { formResult } from '../../src/navigation/form-result'

test('a single preserved string can be used as an input default, even when the visitor cleared it', () => {
  const result = formResult({ status: 'invalid', issues: [] }, { city: '', state: 'CA' }, ['city', 'state', 'zip'])

  expect(result.field('state')).toEqual({ value: 'CA', values: ['CA'], error: undefined })
  expect(result.field('city').value ?? 'Oakland').toBe('')
  expect(result.field('city').values).toEqual([''])
  expect(result.field('zip').value ?? '94601').toBe('94601')
  expect(result.field('zip').values).toEqual([])
})

test('repeated strings stay in order and never supply a scalar default', () => {
  const tags = ['new', '', 'new']
  const result = formResult({ status: 'invalid', issues: [] }, { tags }, ['tags'])

  expect(result.field('tags')).toEqual({ value: undefined, values: tags, error: undefined })
  expect(result).toMatchObject({ status: 'invalid', values: { tags } })
})

test('the first matching path wins and the original issues stay available', () => {
  const issues = [
    { message: 'Check the form.' },
    { path: [], message: 'Try again.' },
    { path: ['address', 'city'], message: 'Check the address.' },
    { path: ['city'], message: 'Enter a city.' },
    { path: ['city'], message: 'Choose a listed city.' },
    { path: ['tags', 1], message: 'Unknown tag.' },
  ]
  const result = formResult({ status: 'invalid', issues }, {}, [])

  expect(result.field('city').error).toBe('Enter a city.')
  expect(result.field('address').error).toBe('Check the address.')
  expect(result.field('address.city').error).toBeUndefined()
  expect(result.field('tags').error).toBe('Unknown tag.')
  expect(result.field('other').error).toBeUndefined()
  expect(result).toEqual({ status: 'invalid', issues, values: {}, field: expect.any(Function) })
})

test('unpreserved fields can have errors but never reveal submitted or inherited values', () => {
  const issues = [{ path: ['password'], message: 'Use a longer password.' }]
  const submitted = { password: 'private', tokens: ['one', 'two'], ['__proto__']: 'private' }
  const result = formResult({ status: 'invalid', issues }, submitted, ['constructor'])

  expect(result.field('password')).toEqual({ error: issues[0]!.message, value: undefined, values: [] })
  for (const name of ['tokens', 'constructor', 'toString', '__proto__']) {
    expect(result.field(name)).toEqual({ value: undefined, values: [], error: undefined })
  }
  expect(result).toEqual({ status: 'invalid', issues, values: {}, field: expect.any(Function) })
})

test.each([
  { status: 'success', data: { city: 'Saved' } },
  { status: 'redirect', location: '/' },
  { status: 'failed', code: 403 },
  { status: 'unanswered' },
] as const)('$status has no validation feedback or submitted values', (outcome) => {
  const result = formResult(outcome, { city: 'Sent' }, ['city'])

  expect(result.field('city')).toEqual({ value: undefined, values: [], error: undefined })
  expect(result).not.toHaveProperty('values')
  expect(outcome).not.toHaveProperty('field')
})
