import { describe, expect, test } from 'vitest'
import { z } from 'zod'

import { preservedFields, readFormFields } from '../../src/actions/form-fields'

/** Read a URL-encoded body the way the server reads a native submission. */
function fieldsOf(body: string) {
  return readFormFields(new URLSearchParams(body))
}

describe('form fields', () => {
  test('a field sent once is a string, and a repeated field is an array in the order the form sent it', () => {
    expect(fieldsOf('name=Apollo&label=design&label=launch')).toEqual({ name: 'Apollo', label: ['design', 'launch'] })
  })

  test('empty fields stay empty strings, and fields the form left out are absent', () => {
    // An unchecked checkbox, an unselected radio button and a disabled input send nothing.
    const fields = fieldsOf('name=&note=')

    expect(fields).toEqual({ name: '', note: '' })
    expect('archived' in fields).toBe(false)
  })

  test('a checked checkbox and the submit button send their values', () => {
    expect(fieldsOf('notify=on&intent=archive')).toEqual({ notify: 'on', intent: 'archive' })
  })

  test('names are taken literally, with no nesting or array convention', () => {
    expect(fieldsOf('owner.name=Ada&tags%5B%5D=a&tags%5B%5D=b&items%5B0%5D=x')).toEqual({
      'owner.name': 'Ada',
      'tags[]': ['a', 'b'],
      'items[0]': 'x',
    })
  })

  test('decodes plus signs and percent escapes as a browser encodes them', () => {
    expect(fieldsOf('name=Grace+Hopper&city=Z%C3%BCrich')).toEqual({ name: 'Grace Hopper', city: 'Zürich' })
  })

  test('line breaks are LF whether the browser encoded them as CRLF or React passed a textarea’s LF', () => {
    expect(fieldsOf('note=one%0D%0Atwo%0Dthree%0Afour')).toEqual({ note: 'one\ntwo\nthree\nfour' })
    expect(readFormFields([['note', 'one\ntwo']])).toEqual({ note: 'one\ntwo' })
  })

  test('leaves out the field that names the action', () => {
    expect(fieldsOf('%24waypoint-action%3Aabc%3Arename=&name=Apollo')).toEqual({ name: 'Apollo' })
  })

  test('fields named like Object.prototype members are ordinary fields and change no prototype', () => {
    const fields = fieldsOf('__proto__=x&__proto__=y&constructor=z&toString=a&hasOwnProperty=b&hasOwnProperty=c')

    expect(Object.getPrototypeOf(fields)).toBe(Object.prototype)
    expect(Object.getOwnPropertyDescriptor(fields, '__proto__')?.value).toEqual(['x', 'y'])
    expect(Object.entries(fields)).toEqual([
      ['__proto__', ['x', 'y']],
      ['constructor', 'z'],
      ['toString', 'a'],
      ['hasOwnProperty', ['b', 'c']],
    ])
    expect(({} as Record<string, unknown>).x).toBeUndefined()
  })

  test('the schema decides how to coerce, require or drop each field', () => {
    const schema = z.object({
      name: z.string().trim().min(1),
      count: z.coerce.number().int(),
      notify: z.stringbool().default(false),
      note: z.string().transform((note) => note || undefined),
      labels: z.union([z.string().transform((label) => [label]), z.array(z.string())]).default([]),
    })

    expect(schema.parse(fieldsOf('name=+Apollo+&count=3&note=&labels=design'))).toEqual({
      name: 'Apollo',
      count: 3,
      notify: false,
      labels: ['design'],
    })
    expect(schema.parse(fieldsOf('name=Apollo&count=3&notify=on&note=Soon&labels=a&labels=b'))).toEqual({
      name: 'Apollo',
      count: 3,
      notify: true,
      note: 'Soon',
      labels: ['a', 'b'],
    })
  })
})

describe('preserved fields', () => {
  const fields = fieldsOf('name=Apollo&password=hunter2&label=design&label=launch')

  test('keep only the named fields, with a repeated field’s values', () => {
    expect(preservedFields(fields, ['name', 'label'])).toEqual({ name: 'Apollo', label: ['design', 'launch'] })
  })

  test('leave out a named field the form didn’t send and names that Object.prototype has', () => {
    expect(preservedFields(fields, ['note', 'toString', '__proto__'])).toEqual({})
  })

  test('are none when the action names none', () => {
    expect(preservedFields(fields, [])).toEqual({})
  })
})
