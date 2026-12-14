import type { JsonValue } from './component-inputs'
import type { ActionArgs, ActionIssue, HostInstance } from './module-types'
import type { ResponseRecord, SomeResponseRecord } from './response'

/**
 * The names of an input object's fields, for each object in a union. A form names a numeric key such as `0` with a
 * string. An action that accepts `unknown` can receive any field.
 */
type FieldNames<Input> = unknown extends Input
  ? string
  : Input extends readonly unknown[]
    ? never
    : Input extends object
      ? Extract<keyof Input, string> | `${Extract<keyof Input, number>}`
      : never

/**
 * A server action declared in a route module's `actions` export. `Args` is the type the handler's second parameter
 * declares, usually `ActionArgs<Module, AppStore>`.
 */
export interface Action<
  Input = unknown,
  Result = unknown,
  Args = ActionArgs,
  Field extends string = FieldNames<Input>,
> {
  /** Validate untrusted input before performing a mutation. */
  handler(input: Input, args: Args): Result | PromiseLike<Result>
  /**
   * The fields a Form shows again when the handler reports invalid input, so the visitor can correct them. The page
   * receives no other submitted field, so leave out anything secret, such as a password. Without this, no field comes
   * back. The issues always do, so their messages must not repeat a secret value either.
   */
  readonly preserve?: readonly Field[]
  /**
   * Whether the page refreshes after a success, so its loaders read the change. Set it to `false` when the page that
   * calls the action doesn't show what it changes, or shows the result itself, for example from the result's `data`.
   * The page still refreshes if the user moves to another page, or a navigation or refresh starts, before the answer
   * arrives, since what it shows next may have been rendered before the change. It also refreshes if the answer's body
   * doesn't arrive, since the page can't show a result it didn't get. A redirect refreshes the page too, since the
   * server may have changed more than the action's data, such as the session. Defaults to `true`.
   *
   * A locally edited application slice keeps its browser value across these refreshes until the next navigation
   * commits, even if the loader supplied a new value for the slice.
   */
  readonly revalidate?: boolean
}

type ValidationResponse = ResponseRecord<{ issues: readonly ActionIssue[] }, 'issues', 422>

/** Only a validation result can use response() in an action. Other records must be JSON. */
type ActionOutput<Result> =
  | HostInstance<'Response'>
  | ValidationResponse
  | void
  | undefined
  | JsonValue<Exclude<Result, HostInstance<'Response'> | SomeResponseRecord>>

/** Report a result that isn't JSON at the handler, where the action declares it. */
type CheckedResult<Result> = [Result] extends [ActionOutput<Result>]
  ? unknown
  : { handler(...args: never): ActionOutput<Result> | PromiseLike<ActionOutput<Result>> }

// An unknown input lets the application validate the JSON it receives before narrowing it.
type JsonInput<Value> = unknown extends Value
  ? Value
  : Value extends CallableFunction
    ? never
    : Value extends readonly unknown[]
      ? { [Index in keyof Value]: JsonInput<Value[Index]> }
      : Value extends object
        ? { [Key in keyof Value]: Key extends symbol ? never : JsonInput<Value[Key]> }
        : Extract<Value, string | number | boolean | null | undefined>

// Check each branch independently so a broader input cannot hide a non-JSON field in a narrower branch.
type InvalidInput<Input> = Input extends JsonInput<Input> ? never : Input

type CheckedInput<Input> = [InvalidInput<Input>] extends [never]
  ? unknown
  : { handler: 'An action handler must accept JSON input.' }

// Infer these names from the actual handler. Inferring the input from preserve would let a typo create a field.
type HandlerFields<Handler> = Handler extends (...args: infer Params) => unknown ? FieldNames<Params[0]> : string

function isFieldList(value: unknown) {
  return Array.isArray(value) && value.every((field: unknown) => typeof field === 'string')
}

/** Only values that `action()` returned can run, so another value in `actions` never becomes callable. */
const declaredActions = new WeakSet<object>()

/**
 * Declare a server action. Annotate the handler's first parameter to type calls from the browser. The second
 * argument supplies URL inputs, the request, its context and the store. Use `ActionArgs<Module, AppStore>` to
 * specify an application store. A handler that ignores input can be called without arguments.
 *
 * Check untrusted values and authorize the request before changing data. Return `response({ issues }, { status: 422 })`
 * for invalid input. Successful actions refresh the page unless they declare `revalidate: false`.
 *
 * Return or throw a native Response to answer a form submission directly. A hydrated call follows a redirect through
 * navigation and reports an HTTP error as `failed`. A successful native answer schedules a refresh and rejects the
 * call because it has no action result data.
 *
 * @example
 * export const actions = {
 *   rename: action({
 *     preserve: ['name'],
 *     handler(input: { name: string }, { context }: ActionArgs<Module>) {
 *       if (typeof input?.name !== 'string' || !input.name.trim()) {
 *         return response({ issues: [{ path: ['name'], message: 'Enter a name.' }] }, { status: 422 })
 *       }
 *       return renameProject(input.name.trim(), context.get(currentUser))
 *     },
 *   }),
 * }
 */
export function action<
  Handler,
  Result,
  Input = undefined,
  Args = ActionArgs,
  Field extends HandlerFields<Handler> = never,
>(
  declaration: Action<Input, Result, Args, Field> & { handler: Handler; input?: never } & CheckedInput<Input> &
    CheckedResult<Result>,
): Action<Input, Result, Args, Field> {
  if (typeof declaration?.handler !== 'function') throw new TypeError('An action handler must be a function.')

  if ('input' in declaration) {
    throw new TypeError('Action input schemas are no longer supported. Validate input inside the handler.')
  }

  const preserve = declaration.preserve ?? []
  if (!isFieldList(preserve)) throw new TypeError('An action’s preserve option must be an array of field names.')

  const revalidate = declaration.revalidate ?? true
  if (typeof revalidate !== 'boolean') throw new TypeError('An action’s revalidate option must be true or false.')

  // Copy the names, so a later change to the declared array can't change what a page shows.
  const declared = Object.freeze({
    handler: declaration.handler,
    preserve: Object.freeze([...preserve]),
    revalidate,
  })
  declaredActions.add(declared)

  return declared
}

/** The server binds actions with its own erased argument type, as it does for loaders. */
export function isAction<Args>(value: unknown): value is Action<unknown, unknown, Args> {
  return typeof value === 'object' && value !== null && declaredActions.has(value)
}
