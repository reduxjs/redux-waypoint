import type { ActionCall, FormFields, FormResult } from '@reduxjs/waypoint'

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
        expectTypeOf(result).toEqualTypeOf<FormResult<Renamed> | null>()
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

test('a Form chooses its own method, encoding and target', () => {
  function check(rename: ActionCall<{ name: string }, Renamed>) {
    return [
      // @ts-expect-error A Form always posts.
      Form({ action: rename, method: 'get' }),
      // @ts-expect-error A Form sends URL-encoded fields.
      Form({ action: rename, encType: 'multipart/form-data' }),
      // @ts-expect-error React runs an enhanced submission in the same window.
      Form({ action: rename, target: '_blank' }),
    ]
  }

  expectTypeOf(check).toBeFunction()
})
