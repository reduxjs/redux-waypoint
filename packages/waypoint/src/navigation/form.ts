import type { ComponentPropsWithRef, ReactElement, ReactNode } from 'react'

import type { FormFields } from '../actions/form-fields'
import type { FieldNames } from '../modules/action'
import type { ActionIssue, ActionResult, PreservedFields } from '../modules/module-types'
import type { FormResult } from './form-result'
import type { GetFormProps } from './get-form'

import { createElement, startTransition, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'

import { readFormFields } from '../actions/form-fields'
import { formResult } from './form-result'
import { GetForm } from './get-form'
import { withNativeSubmission } from './native-submission'
import { ResettableFields } from './resettable-fields'
import { useSubmission, useSubmissionOwner } from './submission'

// Only hydrated submissions report callback errors. Core also compiles without browser globals.
declare function reportError(error: unknown): void

/**
 * What a Form needs to submit a route action natively: the page URL, the action's identity, the fields it preserves
 * and any earlier answer.
 */
export type FormTarget = {
  url: string
  identity: string
  preserve: readonly string[]
  /** The answer to the native submission that rendered this page, if it submitted this action. */
  submission?: { status: 'invalid'; issues: readonly ActionIssue[]; values: FormFields } | undefined
}

/** A route action, as a route component receives it in its `actions` prop. */
export type RouteActionCall = (...args: never) => Promise<ActionResult<unknown>>

type CallData<Call extends RouteActionCall> = Extract<Awaited<ReturnType<Call>>, { status: 'success' }>['data']

type CallPreservedFields<Call> = Call extends PreservedFields<infer Field> ? Field : string

// React's createElement can erase the callable's input to never.
type CallFields<Call extends RouteActionCall> = [Parameters<Call>[0]] extends [never]
  ? string
  : FieldNames<Parameters<Call>[0]>

type CallResult<Call extends RouteActionCall> = FormResult<CallData<Call>, CallPreservedFields<Call>, CallFields<Call>>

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

/** The last answer, its submitting action and visit, and a key that changes with each answer. */
type Answer<Call extends RouteActionCall> = {
  result: CallResult<Call>
  owner: ReturnType<typeof useSubmissionOwner>
  key: number
}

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
 * select's. Switching actions or page visits clears the displayed answer. Refreshing the same action keeps it.
 * Every Form for the same action starts with the answer to a native submission of that action.
 *
 * @example
 * <Form method="get" action="/products">
 *   <input type="search" name="q" />
 *   <button>Search</button>
 * </Form>
 *
 * @example
 * <Form action={actions.rename}>
 *   {(result) => {
 *     const name = result?.field('name')
 *     return (
 *       <>
 *         <input name="name" defaultValue={name?.value ?? previousName} />
 *         {name?.error && <p>{name.error}</p>}
 *         <button>Rename</button>
 *       </>
 *     )
 *   }}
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
  const owner = useSubmissionOwner(identity)
  const [answer, setAnswer] = useState<Answer<Call> | undefined>(
    () => submission && { result: formResult(submission, submission.values, preserve), owner, key: 0 },
  )
  const run = useSubmission()
  const formRef = useRef<HTMLFormElement>(null)
  useImperativeHandle(ref, () => formRef.current!, [])

  // React resets the host form during the answer's commit, before layout effects. Cancel only a stale
  // submission's reset so it can't erase the new action's draft. Later manual resets still work.
  const committedAnswer = useRef(answer)
  useLayoutEffect(() => {
    committedAnswer.current = answer
  }, [answer])

  /** React calls this with the form's fields after hydration. */
  async function submit(form: FormData) {
    const values = submittedFields(form)

    // CheckedAction made sure the action's input accepts form fields.
    const call = action as unknown as (input: FormFields) => Promise<ActionResult<CallData<Call>>>

    const outcome = await run(() => call(values))
    if (!outcome) return

    const result: CallResult<Call> = formResult(outcome, values, preserve)

    // Render the answer with React's reset of the form, in the action's transition.
    startTransition(() => setAnswer((previous) => ({ result, owner, key: (previous?.key ?? 0) + 1 })))
    if (onResult) {
      void Promise.resolve()
        .then(() => onResult(result))
        .catch(reportError)
    }
  }

  const currentAnswer = answer?.owner === owner ? answer : undefined
  const result = currentAnswer?.result ?? null
  const contents = typeof children === 'function' ? children(result) : children

  return createElement(
    'form',
    {
      ...formAttributes,
      ref: formRef,
      action: withNativeSubmission(submit, url, identity),
      onReset(event) {
        if (!currentAnswer && answer !== committedAnswer.current) return event.preventDefault()

        formAttributes.onReset?.(event)
      },
    },
    createElement(
      ResettableFields,
      {
        // Replace the controls on an action switch, keeping React's pending state on the same host form.
        key: identity,
        form: formRef,
        resetKey: currentAnswer?.key ?? 0,
        restoreFocus: result?.status === 'success' || result?.status === 'invalid',
      },
      contents,
    ),
  )
}
