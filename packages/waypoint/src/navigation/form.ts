import type { ComponentPropsWithRef, ReactElement, ReactNode } from 'react'

import type { FormFields } from '../actions/form-fields'
import type { ActionIssue, ActionResult, PreservedFields } from '../modules/module-types'
import type { GetFormProps } from './get-form'
import type { SubmissionResult } from './submission'

import { createElement, startTransition, useImperativeHandle, useRef, useState } from 'react'

import { preservedFields, readFormFields } from '../actions/form-fields'
import { GetForm } from './get-form'
import { withNativeSubmission } from './native-submission'
import { ResettableFields } from './resettable-fields'
import { useSubmission } from './submission'
import { useCurrentVisit } from './use-navigation'

// Only hydrated submissions report callback errors. Core also compiles without browser globals.
declare function reportError(error: unknown): void

/** Raw, pre-validation values. Even a scalar field can have been submitted more than once. */
type FormValues<Field extends string> = { readonly [Name in Field]?: FormFields[string] }

/**
 * The last answer a Form received.
 *
 * - `success`, `redirect` and `failed` are the action's results, as a call from the `actions` prop returns them.
 * - `invalid` also has the sent values of the fields the action's `preserve` option names, so the form can show them
 *   again: React resets a form after its action finishes, and an input whose `defaultValue` is the sent value keeps
 *   it. A field the action doesn't preserve, or that the form didn't send, is absent.
 * - `unanswered`: no answer arrived, for example after a network failure. The action may still have run, and the Form
 *   doesn't send it again.
 */
export type FormResult<Data, Field extends string = string> =
  | Exclude<SubmissionResult<Data>, { status: 'invalid' }>
  | {
      readonly status: 'invalid'
      readonly issues: readonly ActionIssue[]
      readonly values: FormValues<Field>
    }

/**
 * What a Form needs to submit a route action natively: the page URL, the action's identity, the fields it preserves
 * and any earlier answer.
 */
export type FormTarget = {
  url: string
  identity: string
  preserve: readonly string[]
  /** The answer to the native submission that rendered this page, if it submitted this action. */
  submission?: Extract<FormResult<unknown>, { status: 'invalid' }> | undefined
}

/** A route action, as a route component receives it in its `actions` prop. */
export type RouteActionCall = (...args: never) => Promise<ActionResult<unknown>>

type CallData<Call extends RouteActionCall> = Extract<Awaited<ReturnType<Call>>, { status: 'success' }>['data']

type CallFields<Call> = Call extends PreservedFields<infer Field> ? Field : string

type CallResult<Call extends RouteActionCall> = FormResult<CallData<Call>, CallFields<Call>>

/**
 * A form sends a string for a field, so the field must accept one. It can also accept an array, for when the field
 * repeats, but an array alone fails whenever the form sends the field once.
 */
type AcceptsField<Value> = unknown extends Value ? true : [Extract<Value, string>] extends [never] ? false : true

/** An index signature's key, as opposed to the name of a declared field. */
type IsIndexKey<Key> = string extends Key ? true : number extends Key ? true : symbol extends Key ? true : false

/**
 * An index signature whose values are `never` admits no field, so a form satisfies it by sending none.
 * A declared field of type `never` can't be satisfied, so it still fails.
 */
type AcceptsKey<Key, Value> = [Value] extends [never] ? IsIndexKey<Key> : AcceptsField<Value>

/**
 * A form always sends an object of fields, so the action's input must be an object whose fields each accept a
 * string. A handler can narrow an `unknown` field. An input of `never` means TypeScript didn't infer the action,
 * as when `createElement` receives Form, so it isn't checked.
 */
type AcceptsFields<Input> = unknown extends Input
  ? true
  : [Input] extends [never]
    ? true
    : [Exclude<Input, undefined>] extends [infer Fields]
      ? [Fields] extends [never]
        ? false
        : [Fields] extends [readonly unknown[]]
          ? false
          : [Fields] extends [object]
            ? false extends { [Key in keyof Fields]-?: AcceptsKey<Key, Fields[Key]> }[keyof Fields]
              ? false
              : true
            : false
      : false

/** Report an action whose input can't come from a form at the Form's `action`. */
type CheckedAction<Call extends RouteActionCall> =
  AcceptsFields<Parameters<Call>[0]> extends true
    ? unknown
    : { action: 'A Form sends an object of text fields, so its action must accept a string for each.' }

type FormAttributes = Omit<ComponentPropsWithRef<'form'>, 'action' | 'method' | 'encType' | 'target' | 'children'>

type ActionFormProps<Call extends RouteActionCall> = FormAttributes &
  CheckedAction<Call> & {
    method?: never
    replace?: never
    scroll?: never
    params?: never
    /** A route action from the route component's `actions` prop. */
    action: Call
    /**
     * Called once with the answer to a hydrated submission, after the action settles and the Form queues its reset.
     * The callback belongs to the submission, so it still runs if navigation unmounts the Form. Native submissions
     * can render an answer without invoking it. The Form does not wait for asynchronous callbacks. A thrown error
     * or rejected promise is reported to the browser independently of the submission.
     */
    onResult?: (result: CallResult<Call>) => void | Promise<void>
    /** The form's contents, or a function that renders them from the last answer. */
    children?: ReactNode | ((result: CallResult<Call> | null) => ReactNode)
  }

/** Forward a callable route action or a GET destination through a typed Form wrapper. */
export type FormProps<Action extends RouteActionCall | string = RouteActionCall | string> =
  Action extends RouteActionCall ? ActionFormProps<Action> : Action extends string ? GetFormProps<Action> : never

/** Route views register the identity of each callable and the fields needed to submit it natively. */
const formTargets = new WeakMap<RouteActionCall, FormTarget>()

export function registerFormTarget(action: RouteActionCall, target: FormTarget) {
  formTargets.set(action, target)
}

/** A refresh can recreate the callable for the same action. Outside a route, use the function itself. */
export function actionIdentityFor(action: RouteActionCall) {
  return formTargets.get(action)?.identity ?? action
}

/** The part of the host's FormData that a Form reads. Core source compiles without DOM globals. */
type HostFormData = { forEach(callback: (value: string | { name: string }, name: string) => void): void }

/** URL-encoded forms send a file's name in place of the file, as a native submission does. */
function submittedFields(form: FormData) {
  const entries: [string, string][] = []
  ;(form as unknown as HostFormData).forEach((value, name) => {
    entries.push([name, typeof value === 'string' ? value : value.name])
  })

  return readFormFields(entries)
}

/** The last answer, the visit that submitted it, and a key that changes with each answer. */
type Answer<Call extends RouteActionCall> = { result: CallResult<Call>; visit: object | undefined; key: number }

/**
 * With `method="get"`, navigate to `action` (the current URL by default) with the form's fields as its query.
 * The destination accepts the same templates and route-relative paths as Link. After hydration, useNavigation
 * reports the pending visit. The browser handles the submission before hydration and without JavaScript.
 *
 * Without a method, submit a route action. The HTML posts the fields to the page and names the action in a hidden
 * field, so it works before the app hydrates and without JavaScript. Without JavaScript, a success redirects back to
 * the page, so reloading it doesn't submit the form again, and invalid fields render the page with this Form's
 * `invalid` result. The server leaves every field the action doesn't preserve out of that page.
 *
 * After hydration, React runs the submission as a form action: `useFormStatus` reports it as pending, the submit
 * button's name and value are among the fields, and the form resets when it finishes. Waypoint calls the action with
 * the fields, as a call from the `actions` prop does: a success stays pending until a page requested after the answer
 * commits or a refresh for it fails. A success of an action that declares `revalidate: false` doesn't wait for a
 * refresh, unless the user started to leave the page, or a refresh started, before it arrived. A redirect navigates.
 * While a submission is pending, the Form ignores another.
 *
 * Each field becomes a string, or an array of strings when the form sends it more than once. Empty fields stay empty
 * strings, line breaks are LF, and unchecked checkboxes are absent. Names aren't nested. The handler can convert them
 * to other types. URL-encoded forms can't send files, so a file field sends its name.
 *
 * The Form renders its contents again from each answer, so default values apply after the reset, including a
 * select's. An answer belongs to the page visit that submitted it. Every Form for the same action starts with the
 * answer to a native submission of that action.
 *
 * @example
 * <Form method="get" action="/products">
 *   <input type="search" name="q" />
 *   <button>Search</button>
 * </Form>
 *
 * @example
 * <Form action={actions.rename}>
 *   {(result) => (
 *     <>
 *       <input name="name" defaultValue={result?.status === 'invalid' ? (result.values.name ?? '') : ''} />
 *       <button>Rename</button>
 *       {result?.status === 'invalid' && <p>{result.issues.map((issue) => issue.message).join(' ')}</p>}
 *     </>
 *   )}
 * </Form>
 */
export function Form<Call extends RouteActionCall, const To extends string = string>(
  props: ActionFormProps<Call> | GetFormProps<To>,
): ReactElement {
  return props.method === 'get' ? createElement(GetForm<To>, props) : createElement(ActionForm<Call>, props)
}

function ActionForm<Call extends RouteActionCall>({
  action,
  children,
  onResult,
  ref,
  ...formAttributes
}: ActionFormProps<Call>): ReactElement {
  const target = formTargets.get(action)
  if (!target) throw new TypeError('A Form submits an action from its route component’s actions prop.')

  const { url, identity, preserve, submission } = target
  const visit = useCurrentVisit()
  const [answer, setAnswer] = useState<Answer<Call> | undefined>(submission && { result: submission, visit, key: 0 })
  const run = useSubmission()
  const formRef = useRef<HTMLFormElement>(null)
  useImperativeHandle(ref, () => formRef.current!, [])

  /** React calls this with the form's fields after hydration. */
  async function submit(form: FormData) {
    const values = submittedFields(form)

    // CheckedAction made sure the action's input accepts form fields.
    const call = action as unknown as (input: FormFields) => Promise<ActionResult<CallData<Call>>>

    const outcome = await run(() => call(values))
    if (!outcome) return

    // Keep only the sent fields the action preserves, as a native submission's page does.
    const result: CallResult<Call> =
      outcome.status === 'invalid'
        ? { ...outcome, values: preservedFields(values, preserve) as FormValues<CallFields<Call>> }
        : outcome

    // Render the answer with React's reset of the form, in the action's transition.
    startTransition(() => setAnswer((previous) => ({ result, visit, key: (previous?.key ?? 0) + 1 })))
    if (onResult) {
      void Promise.resolve()
        .then(() => onResult(result))
        .catch(reportError)
    }
  }

  const result = answer && answer.visit === visit ? answer.result : null
  const contents = typeof children === 'function' ? children(result) : children

  return createElement(
    'form',
    { ...formAttributes, ref: formRef, action: withNativeSubmission(submit, url, identity) },
    createElement(
      ResettableFields,
      {
        form: formRef,
        resetKey: answer?.key ?? 0,
        restoreFocus: result?.status === 'success' || result?.status === 'invalid',
      },
      contents,
    ),
  )
}
