import { actionFieldName } from '../actions/form-fields'

/** What React DOM's server renderer reads from a form action's `$$FORM_ACTION`. */
type NativeSubmission = { name: string; action: string; method: 'POST'; encType: 'application/x-www-form-urlencoded' }

/**
 * Let React render a form whose action is a function as an HTML form that the browser can submit itself.
 *
 * This uses React DOM's progressive enhancement hook, which React's own server actions use. It isn't a documented API,
 * and the Form's exact-HTML test checks it against the React DOM version in the workspace catalog. As of 19.3.1:
 *
 * - When the server renders a `<form>` whose `action` is a function, it calls `action.$$FORM_ACTION(prefix)` with an
 *   ID for that form. A thrown promise suspends the form. Any other error is logged, and React renders a
 *   `javascript:` action that replays the submission after hydration.
 * - React writes the returned `action`, `method`, `encType` and `target` as attributes when they aren't null. When
 *   `name` isn't null, it writes an empty `<input type="hidden" name={name}>` as the form's first child, followed by
 *   a hidden input for each entry of `data`. Waypoint names the action in that field's name, as React does.
 * - Hydration accepts the server's attributes and hidden input without a mismatch. When React next renders the form
 *   with a new action, it sets the `action` attribute to a `javascript:` URL that throws, and its submit listener runs
 *   the action. The hidden input stays, so a hydrated submission's FormData has it. `readFormFields` drops it.
 *
 * The form must not set `method`, `encType` or `target` itself: React warns about them when `action` is a function.
 */
export function withNativeSubmission<Submit extends (form: FormData) => unknown>(
  submit: Submit,
  url: string,
  identity: string,
): Submit & { $$FORM_ACTION(): NativeSubmission } {
  return Object.assign(submit, {
    $$FORM_ACTION: (): NativeSubmission => ({
      name: actionFieldName(identity),
      action: url,
      method: 'POST',
      encType: 'application/x-www-form-urlencoded',
    }),
  })
}
