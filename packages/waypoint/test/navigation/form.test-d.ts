import type { ActionCall, FormFields, FormProps, FormResult } from '@reduxjs/waypoint'

import { Form } from '@reduxjs/waypoint'
import { expectTypeOf, test } from 'vitest'

type Renamed = { name: string }

// Calling Form checks its props as JSX would.

test('a Form renders its contents from the action’s last answer', () => {
  function check(rename: ActionCall<{ name: string }, Renamed>) {
    return Form({
      action: rename,
      id: 'rename',
      onReset: () => {},
      children: (result) => {
        expectTypeOf(result).toEqualTypeOf<FormResult<Renamed, string, 'name'> | null>()
        if (result?.status === 'success') expectTypeOf(result.data).toEqualTypeOf<Renamed>()
        // Only the fields the action preserves come back, so any field can be absent.
        if (result?.status === 'invalid') expectTypeOf(result.values).toEqualTypeOf<Partial<FormFields>>()
        expectTypeOf<NonNullable<typeof result>['status']>().toEqualTypeOf<
          'success' | 'invalid' | 'redirect' | 'failed' | 'unanswered'
        >()

        return null
      },
    })
  }

  expectTypeOf(check).toBeFunction()
})

test('render and onResult accept every input field but only preserved fields can have values', () => {
  type Input = { city: string; tags?: string | readonly string[]; password: string }
  type Save = ActionCall<Input, void, 'city' | 'tags'>
  type Result = Parameters<NonNullable<FormProps<Save>['onResult']>>[0]

  function check(save: Save) {
    return Form({
      action: save,
      onResult(result) {
        expectTypeOf(result.field('city').value).toEqualTypeOf<string | undefined>()
        expectTypeOf(result.field('password').error).toEqualTypeOf<string | undefined>()
        // @ts-expect-error The action has no such input field.
        result.field('ctiy')
      },
      children(result) {
        expectTypeOf(result).toEqualTypeOf<Result | null>()
        const city = result?.field('city')
        expectTypeOf(city?.value ?? 'London').toEqualTypeOf<string>()
        expectTypeOf(city?.error).toEqualTypeOf<string | undefined>()
        if (!result) return null

        expectTypeOf(result.field('tags').values).toEqualTypeOf<readonly string[]>()
        expectTypeOf(result.field('password').value).toEqualTypeOf<undefined>()
        expectTypeOf(result.field('password').values).toEqualTypeOf<readonly []>()
        // @ts-expect-error The action has no such input field.
        result.field('ctiy')
        if (result.status === 'invalid') {
          expectTypeOf(result.values.city).toEqualTypeOf<string | readonly string[] | undefined>()
          // @ts-expect-error The raw values omit unpreserved fields too.
          void result.values.password
        }

        return null
      },
    })
  }

  expectTypeOf(check).toBeFunction()
})

test('field names follow the action input independently of preserve', () => {
  type Input = { email: string } | { 0: string } | undefined
  type Result = Parameters<NonNullable<FormProps<ActionCall<Input, void, never>>['onResult']>>[0]
  type OpenResult = Parameters<NonNullable<FormProps<ActionCall<unknown, void, 'city'>>['onResult']>>[0]

  function check(result: Result, open: OpenResult, name: string) {
    expectTypeOf(result.field('0').error).toEqualTypeOf<string | undefined>()
    expectTypeOf(result.field('email').value).toEqualTypeOf<undefined>()
    // @ts-expect-error Numeric keys are submitted as strings.
    result.field(0)
    expectTypeOf(open.field(name).value).toEqualTypeOf<string | undefined>()
    expectTypeOf(open.field('other').value).toEqualTypeOf<undefined>()
  }

  expectTypeOf(check).toBeFunction()
})

test('a Form submits actions whose input fields accept strings', () => {
  function check(
    text: ActionCall<{ name: string; note?: string | undefined }, void>,
    choices: ActionCall<{ labels: string[] | string; status: 'active' | 'paused' }, void>,
    coerced: ActionCall<{ count?: unknown }, void>,
    optional: ActionCall<{ name: string } | undefined, void>,
    anything: ActionCall<unknown, void>,
    count: ActionCall<{ count: number }, void>,
    flags: ActionCall<{ pinned: boolean }, void>,
    list: ActionCall<string[], void>,
    nothing: ActionCall<undefined, void>,
    many: ActionCall<{ labels: string[] }, void>,
    none: ActionCall<{}, void>,
  ) {
    return [
      Form({ action: text }),
      Form({ action: choices }),
      Form({ action: coerced }),
      Form({ action: optional }),
      Form({ action: anything }),
      Form({ action: none }),
      // @ts-expect-error A form sends text, so a field that only accepts a number never validates.
      Form({ action: count }),
      // @ts-expect-error A checkbox sends its value or nothing, never a boolean.
      Form({ action: flags }),
      // @ts-expect-error A form sends an object of fields.
      Form({ action: list }),
      // @ts-expect-error A form always sends its fields, even when it has none.
      Form({ action: nothing }),
      // @ts-expect-error A field the form sends once arrives as a string.
      Form({ action: many }),
    ]
  }

  expectTypeOf(check).toBeFunction()
})

test('a Form can submit an empty record but cannot satisfy impossible fields', () => {
  function check(
    noFields: ActionCall<Record<string, never>, void>,
    unusable: ActionCall<{ name: never }, void>,
    counts: ActionCall<Record<string, number>, void>,
  ) {
    return [
      Form({ action: noFields }),
      // @ts-expect-error A required field that accepts no value never validates.
      Form({ action: unusable }),
      // @ts-expect-error Every field a form sends arrives as a string.
      Form({ action: counts }),
    ]
  }

  expectTypeOf(check).toBeFunction()
})

test('a mutation Form chooses its own method, encoding and target', () => {
  function check(rename: ActionCall<{ name: string }, Renamed>) {
    return [
      // @ts-expect-error A GET form cannot submit a callable.
      Form({ action: rename, method: 'get' }),
      // @ts-expect-error A Form sends URL-encoded fields.
      Form({ action: rename, encType: 'multipart/form-data' }),
      // @ts-expect-error React runs an enhanced submission in the same window.
      Form({ action: rename, target: '_blank' }),
    ]
  }

  expectTypeOf(check).toBeFunction()
})

test('GET forms use navigation destinations and take their query from controls', () => {
  expectTypeOf<FormProps<'/shops/:id'>['params']>().toEqualTypeOf<{ id: string } | undefined>()
  expectTypeOf<FormProps<ActionCall<{ name: string }, Renamed>>['action']>().toEqualTypeOf<
    ActionCall<{ name: string }, Renamed>
  >()

  function check(save: ActionCall<{ name: string }, Renamed>, destination: string) {
    Form({ method: 'get' })
    Form({ method: 'get', action: '../products', replace: true, scroll: false, target: '_self' })
    Form({ method: 'get', action: '/shops/:id/products?old#results', params: { id: '42' } })
    Form({ method: 'get', action: destination, params: { id: '42' } })
    Form({ method: 'get', action: destination ? '/products/:id' : '/shops/:shop', params: { id: '42', shop: 'A' } })

    // @ts-expect-error A URL requires method="get".
    Form({ action: '/products' })
    // @ts-expect-error A mutation requires a callable.
    Form({})
    // @ts-expect-error Each possible template must have its parameters.
    Form({ method: 'get', action: destination ? '/products/:id' : '/shops/:shop', params: { id: '42' } })
    // @ts-expect-error A template needs its parameters.
    Form({ method: 'get', action: '/shops/:id/products' })
    // @ts-expect-error A concrete destination has no path parameters.
    Form({ method: 'get', action: '/products', params: { id: '42' } })
    // @ts-expect-error The current location has no template.
    Form({ method: 'get', params: { id: '42' } })
    // @ts-expect-error The fields replace the query.
    Form({ method: 'get', search: { q: 'hat' } })
    // @ts-expect-error Navigation has no action result.
    Form({ method: 'get', onResult: () => {} })
    // @ts-expect-error Only an action can render its result.
    Form({ method: 'get', children: () => null })
    // @ts-expect-error Mutations don't choose how to write history.
    Form({ action: save, replace: true })
    // @ts-expect-error Scroll options belong to navigation.
    Form({ action: save, scroll: true })
  }

  expectTypeOf(check).toBeFunction()
})
