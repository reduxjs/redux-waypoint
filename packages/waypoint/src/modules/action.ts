import type { StandardSchemaV1 } from '@standard-schema/spec'

import type { JsonValue } from './component-inputs'
import type { ActionArgs, HostInstance } from './module-types'

import { isStandardSchema } from './standard-schema'

/**
 * The names of an input object's fields, for each object in a union. A form names a numeric key such as `0` with a
 * string. A schema whose input is `unknown` can receive any field.
 */
type FieldNames<Input> = unknown extends Input
  ? string
  : Input extends readonly unknown[]
    ? never
    : Input extends object
      ? Extract<keyof Input, string> | `${Extract<keyof Input, number>}`
      : never

/** A field of the action's input that a form can send. */
export type InputField<Schema extends StandardSchemaV1 | undefined> = Schema extends StandardSchemaV1
  ? FieldNames<StandardSchemaV1.InferInput<Schema>>
  : never

type HandlerInput<Schema> = Schema extends StandardSchemaV1 ? StandardSchemaV1.InferOutput<Schema> : undefined

/**
 * A server action declared in a route module's `actions` export. `Args` is the type the handler's second parameter
 * declares, usually `ActionArgs<Module, AppStore>`.
 */
export interface Action<
  Schema extends StandardSchemaV1 | undefined = StandardSchemaV1 | undefined,
  Result = unknown,
  Args = ActionArgs<never>,
  Field extends InputField<Schema> = InputField<Schema>,
> {
  /** The declared input schema, or undefined for a handler that takes no caller input. */
  readonly input: Schema
  /** Perform the mutation with the validated input. Return or throw a Response to answer with it, such as a redirect. */
  handler(input: HandlerInput<Schema>, args: Args): Result | PromiseLike<Result>
  /**
   * The fields a Form shows again when a submission fails the schema, so the visitor can correct them. The page
   * receives no other submitted field, so leave out anything secret, such as a password. Without this, no field comes
   * back. The schema's issues always do, so their messages must not repeat a secret value either.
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

/** A native Response answers the request directly. Other results travel as JSON, or the handler can return nothing. */
type ActionOutput<Result> =
  | HostInstance<'Response'>
  | void
  | undefined
  | JsonValue<Exclude<Result, HostInstance<'Response'>>>

/** Report a result that isn't JSON at the handler, where the action declares it. */
type CheckedResult<Result> = [Result] extends [ActionOutput<Result>]
  ? unknown
  : { handler(...args: never): ActionOutput<Result> | PromiseLike<ActionOutput<Result>> }

/**
 * The browser sends the input as JSON, so a schema that expects a Date, a Map or a bigint would never receive one.
 * Fields typed `unknown`, as coercing schemas declare them, can still parse what arrives.
 */
type JsonInput<Value> = unknown extends Value
  ? Value
  : Value extends CallableFunction
    ? never
    : Value extends readonly unknown[]
      ? { [Index in keyof Value]: JsonInput<Value[Index]> }
      : Value extends object
        ? { [Key in keyof Value]: Key extends symbol ? never : JsonInput<Value[Key]> }
        : Extract<Value, string | number | boolean | null | undefined>

/** Report a schema whose input isn't JSON at its `input`, where the action declares it. */
type CheckedInput<Schema extends StandardSchemaV1> = [StandardSchemaV1.InferInput<Schema>] extends [
  JsonInput<StandardSchemaV1.InferInput<Schema>>,
]
  ? unknown
  : { input: 'An action input schema must accept JSON values.' }

type ArgumentlessAction<Result, Args> = Omit<Action<undefined, Result, Args>, 'input'> & { input?: never }

function isFieldList(value: unknown) {
  return Array.isArray(value) && value.every((field: unknown) => typeof field === 'string')
}

/** Only values that `action()` returned can run, so another value in `actions` never becomes callable. */
const declaredActions = new WeakSet<object>()

/**
 * Declare a server action. The handler receives the validated input and, as its second argument, the route's parsed
 * `params` and `search`, the request, the request context and the request's store. Annotate that argument with
 * `ActionArgs<Module, AppStore>` to type them. The client calls the action through the route component's `actions`
 * prop, with the schema's input type, and receives the handler's result. After a success, the page refreshes, so its
 * loaders read the change, unless the action sets `revalidate: false`. Omit `input` for an action called with no
 * arguments or submitted by a form with no fields. Its handler receives undefined.
 *
 * Return or throw a native Response to answer a form submission directly. A hydrated call follows a redirect through
 * navigation and reports an HTTP error as `failed`. A successful native answer schedules a refresh and rejects the
 * call because it has no action result data.
 *
 * @example
 * export const actions = {
 *   rename: action({
 *     input: z.object({ name: z.string().trim().min(1) }),
 *     // A Form shows the name again after an invalid submission.
 *     preserve: ['name'],
 *     async handler(input, { params, context }: ActionArgs<Module>) {
 *       return renameProject(params.id, input.name, context.get(currentUser))
 *     },
 *   }),
 * }
 */
export function action<Result, Args = ActionArgs<never>>(
  declaration: ArgumentlessAction<Result, Args> & CheckedResult<Result>,
): Action<undefined, Result, Args>
export function action<Schema extends StandardSchemaV1, Result, Args = ActionArgs<never>>(
  declaration: Action<Schema, Result, Args, never> & CheckedInput<Schema> & CheckedResult<Result>,
): Action<Schema, Result, Args, never>
export function action<
  Schema extends StandardSchemaV1,
  Result,
  Args = ActionArgs<never>,
  Field extends InputField<Schema> = InputField<Schema>,
>(
  declaration: Action<Schema, Result, Args, Field> & CheckedInput<Schema> & CheckedResult<Result>,
): Action<Schema, Result, Args, Field>
export function action(
  declaration: Omit<Action<StandardSchemaV1 | undefined, unknown, never>, 'input'> & { input?: StandardSchemaV1 },
): Action<StandardSchemaV1 | undefined, unknown, never> {
  if (typeof declaration?.handler !== 'function') throw new TypeError('An action handler must be a function.')
  if ('input' in declaration && !isStandardSchema(declaration.input)) {
    throw new TypeError('An action input must be a Standard Schema V1 validator. Supply a schema or omit input.')
  }

  const preserve = declaration.preserve ?? []
  if (!isFieldList(preserve)) throw new TypeError('An action’s preserve option must be an array of field names.')
  if (declaration.input === undefined && preserve.length > 0) {
    throw new TypeError('An action without input has no fields to preserve.')
  }

  const revalidate = declaration.revalidate ?? true
  if (typeof revalidate !== 'boolean') throw new TypeError('An action’s revalidate option must be true or false.')

  // Copy the names, so a later change to the declared array can't change what a page shows.
  const declared = Object.freeze({
    input: declaration.input,
    handler: declaration.handler,
    preserve: Object.freeze([...preserve]),
    revalidate,
  })
  declaredActions.add(declared)

  return declared
}

/** The server binds actions with its own erased argument type, as it does for loaders. */
export function isAction<Args>(value: unknown): value is Action<StandardSchemaV1 | undefined, unknown, Args> {
  return typeof value === 'object' && value !== null && declaredActions.has(value)
}
