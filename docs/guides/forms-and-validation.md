---
title: Forms and Validation
description: >-
  Submit a Redux Waypoint form to a route action, display field errors, and preserve edits when
  validation fails, even before JavaScript loads.
---

Use `Form` with a route action to submit text fields, show validation messages, and keep edits
visible even when JavaScript hasn't loaded. For a search or filter that changes the URL, use a
[GET form](./parameters.md#submit-a-search).

## Submit named fields

In an interactive route, pass the function from the route's `actions` prop directly to `Form`. Leave
off `method`. Waypoint supplies the POST target and identifies the action for the server.

<!-- typecheck
```ts group="simple" title="settings.server.ts"
export declare function saveCity(city: string): Promise<void>
```
-->

```tsx group="simple" title="settings.tsx"
import { action, Form, response, type RouteProps } from '@reduxjs/waypoint'
import { saveCity } from './settings.server'

export const actions = {
  save: action({
    async handler(input: { city: string }) {
      if (typeof input?.city !== 'string' || !input.city.trim()) {
        return response({ issues: [{ message: 'Enter a city.' }] }, { status: 422 })
      }

      await saveCity(input.city.trim())
    },
  }),
}

export default function Settings({ actions }: RouteProps<typeof import('./settings')>) {
  return (
    <Form action={actions.save}>
      {(result) => (
        <>
          <label>
            City <input name="city" />
          </label>
          <button>Save</button>
          {result?.status === 'invalid' && <p role="alert">{result.issues[0]?.message}</p>}
        </>
      )}
    </Form>
  )
}
```

Here `saveCity` writes the current user's setting after checking permission. The handler sees an
object of fields. A single control sends a string, even for a number input. Repeated names produce
an array in submission order. Unchecked checkboxes and disabled fields are absent. Names like
`address.city` are literal. File controls send filenames, not file contents.

Validate the received values before using them. For a group of checkboxes, accept a single value as
well as several. Use `FormFields` for a general collection of text fields.

```ts
import type { FormFields } from '@reduxjs/waypoint'

function selectedTags(fields: FormFields) {
  const tags = fields.tag
  return typeof tags === 'string' ? [tags] : (tags ?? [])
}
```

## Keep edits visible after validation

Add a field path to an issue to associate it with an input. Set `preserve` on the action to choose
which raw values come back after validation. By default, no fields come back.

Here `readCity` and `saveCity` read and update the current customer's address on the server.

<!-- typecheck
```ts group="city" title="address.server.ts"
export declare function readCity(): Promise<string>
export declare function saveCity(city: string): Promise<void>
```
-->

```tsx group="city" title="address.tsx"
import { action, response } from '@reduxjs/waypoint'
import { readCity, saveCity } from './address.server'

export async function loader() {
  return { city: await readCity() }
}

export const actions = {
  save: action({
    preserve: ['city'],
    async handler(input: { city: string }) {
      if (typeof input?.city !== 'string' || !input.city.trim()) {
        const issues = [{ path: ['city'], message: 'Enter a city.' }]
        return response({ issues }, { status: 'unprocessable_content' })
      }

      await saveCity(input.city.trim())
    },
  }),
}
```

The named status `'unprocessable_content'` is HTTP 422. Add the view to the same file. Use the
form's render function to read the last result, including the original text and the first validation
message for each field.

```tsx group="city"
import { Form, type RouteProps } from '@reduxjs/waypoint'

export default function Address({ data, actions }: RouteProps<typeof import('./address')>) {
  return (
    <Form action={actions.save}>
      {(result) => {
        const city = result?.field('city')

        return (
          <>
            <label htmlFor="city">City</label>
            <input
              id="city"
              name="city"
              defaultValue={city?.value ?? data.city}
              aria-invalid={!!city?.error}
              aria-describedby={city?.error ? 'city-error' : undefined}
            />
            {city?.error && <span id="city-error">{city.error}</span>}
            <button>Save</button>
            {result?.status === 'success' && <p role="status">Saved.</p>}
            {result?.status === 'failed' && <p role="alert">Save failed ({result.code}).</p>}
            {result?.status === 'unanswered' && <p>Check your address before saving again.</p>}
          </>
        )
      }}
    </Form>
  )
}
```

Before submission, `result` is `null` and the input shows the saved city. React resets the form
after submission. On a validation error, `defaultValue` supplies the submitted text again. The `??`
keeps an empty string intact. After a successful save, the refreshed loader supplies the new city.

- **`value`** is the preserved string when the field was sent once. If it was sent more than once,
  `value` is `undefined`. Use **`values`** for all preserved strings in submission order, including
  duplicates.
- Missing fields and fields left out of `preserve` have `value: undefined` and `values: []`. Both
  can still have an **`error`**. Leave passwords out of `preserve` and keep secrets out of
  validation messages.
- `error` is the first message whose path starts with the field name. For example, `['tags', 1]`
  belongs to `field('tags')`. Names are literal. An issue with no path or an empty path belongs to
  the whole form. For a summary or finer control, read `result.issues` and `result.values` when
  `result.status === 'invalid'`.
- Other answers have no field errors or preserved values. A native submission can render validation
  feedback without JavaScript. After hydration, `onResult` receives the same field accessor as the
  render function for each new submission.

## Disable the submit button while saving

Render this button **inside** `Form`. React's `useFormStatus` reads the enclosing form, so calling
it in the same component that creates the form won't track that form.

```tsx
import { useFormStatus } from 'react-dom'

export function SaveButton() {
  const { pending } = useFormStatus()
  return <button disabled={pending}>{pending ? 'Saving…' : 'Save'}</button>
}
```

## What happens without JavaScript?

- **Native submission** posts to the page. An ordinary success redirects back with a 303 so the
  browser reads the updated page with GET. A validation failure renders the page with status 422,
  issues, and preserved fields. Middleware runs again for the page with a fresh context.
- **After hydration** the form calls the action and normally waits for
  [revalidation](./revalidation.md) on success. Validation updates the form without refreshing the
  page. A rejected call becomes `unanswered`. The change may have gone through, so Waypoint doesn't
  repeat it.

Use the render function for feedback that should also work on a native submission. Use `onResult`
for a side effect after a hydrated submission. It can still run after the form unmounts. Switching
actions or committing a new page visit clears the displayed answer and keeps late answers from
replacing a newer draft.
