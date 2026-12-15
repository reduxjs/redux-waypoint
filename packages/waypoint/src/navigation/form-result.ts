import type { FormFields } from '../actions/form-fields'
import type { ActionIssue } from '../modules/module-types'
import type { SubmissionResult } from './submission'

import { preservedFields } from '../actions/form-fields'

/** Raw, pre-validation values. Even a scalar field can have been submitted more than once. */
type FormValues<Preserved extends string> = { readonly [Name in Preserved]?: FormFields[string] }

type FormAnswer<Data, Preserved extends string> =
  | Exclude<SubmissionResult<Data>, { status: 'invalid' }>
  | {
      readonly status: 'invalid'
      readonly issues: readonly ActionIssue[]
      readonly values: FormValues<Preserved>
    }

/** Intersect the requested name with the preserved names. An empty intersection still allows an error. */
type FieldResult<PreservedName extends string = string> = {
  /** The single preserved string, including an empty string. Absent for repeated fields. */
  readonly value: [PreservedName] extends [never] ? undefined : string | undefined
  /** All preserved strings in submission order, or an empty list. */
  readonly values: [PreservedName] extends [never] ? readonly [] : readonly string[]
  /** The first message whose issue path starts with this field’s name. */
  readonly error: string | undefined
}

/**
 * The last answer a Form received.
 *
 * - `success`, `redirect` and `failed` are the action's results, as a call from the `actions` prop returns them.
 * - `invalid` also has the sent values of the fields the action's `preserve` option names, so the form can show them
 *   again after React resets it. A field the action doesn't preserve, or that the form didn't send, is absent.
 * - `unanswered`: no answer arrived, for example after a network failure. The action may still have run, and the Form
 *   doesn't send it again.
 */
export type FormResult<Data, Preserved extends string = string, Field extends string = string> = {
  /** Read a field's preserved values and first validation message. Only an invalid answer has either. */
  field<Name extends Field>(name: Name): FieldResult<Name & Preserved>
} & FormAnswer<Data, Preserved>

/** Add field access only where a Form consumes an answer. Never capture the full submission in the accessor. */
export function formResult<Data, Preserved extends string, Field extends string>(
  outcome: SubmissionResult<Data>,
  submitted: FormFields,
  preserve: readonly string[],
): FormResult<Data, Preserved, Field> {
  const invalid = outcome.status === 'invalid'
  const values: FormFields = invalid ? preservedFields(submitted, preserve) : {}
  const issues = invalid ? outcome.issues : []

  function field<Name extends Field>(name: Name): FieldResult<Name & Preserved>
  function field(name: string): FieldResult {
    const raw = Object.hasOwn(values, name) ? values[name] : undefined
    const error = issues.find((issue) => issue.path?.[0] === name)?.message

    return {
      value: typeof raw === 'string' ? raw : undefined,
      values: typeof raw === 'string' ? [raw] : (raw ?? []),
      error,
    }
  }

  if (!invalid) return { ...outcome, field }

  // The registered target supplies the same names the callable carries as type-only metadata.
  return { status: 'invalid', issues, values: values as FormValues<Preserved>, field }
}
