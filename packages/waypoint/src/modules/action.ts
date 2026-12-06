import type { StandardSchemaV1 } from '@standard-schema/spec'

import type { JsonValue } from './component-inputs'
import type { ActionArgs } from './module-types'

/**
 * A server action declared in a route module's `actions` export. `Args` is the type the handler's second parameter
 * declares, usually `ActionArgs<Module, AppStore>`.
 */
export interface Action<Schema extends StandardSchemaV1 = StandardSchemaV1, Result = unknown, Args = ActionArgs> {
  /** A Standard Schema that validates the caller's input before the handler runs. */
  readonly input: Schema
  /** Perform the mutation with the validated input. Throw a Response to answer with it, such as a redirect. */
  handler(input: StandardSchemaV1.InferOutput<Schema>, args: Args): Result | PromiseLike<Result>
}

/** Action results travel to the browser as JSON. A handler can also return nothing. */
type ActionData<Result> = void | undefined | JsonValue<Result>

/** Report a result that isn't JSON at the handler, where the action declares it. */
type CheckedResult<Result> = [Result] extends [ActionData<Result>]
  ? unknown
  : { handler(...args: never): ActionData<Result> | PromiseLike<ActionData<Result>> }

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

/** Only values that `action()` returned can run, so another value in `actions` never becomes callable. */
const declaredActions = new WeakSet<object>()

function isStandardSchema(value: unknown): value is StandardSchemaV1 {
  const standard = (value as Partial<StandardSchemaV1> | null)?.['~standard']
  return standard?.version === 1 && typeof standard.validate === 'function'
}

/**
 * Declare a server action. The handler receives the validated input and, as its second argument, the route's parsed
 * `params` and `search`, the request, the request context and the request's store. Annotate that argument with
 * `ActionArgs<Module, AppStore>` to type them. The client calls the action through the route component's `actions`
 * prop, with the schema's input type, and receives the handler's result.
 *
 * @example
 * export const actions = {
 *   rename: action({
 *     input: z.object({ name: z.string().trim().min(1) }),
 *     async handler(input, { params, context }: ActionArgs<Module>) {
 *       return renameProject(params.id, input.name, context.get(currentUser))
 *     },
 *   }),
 * }
 */
export function action<Schema extends StandardSchemaV1, Result, Args = ActionArgs>(
  declaration: Action<Schema, Result, Args> & CheckedInput<Schema> & CheckedResult<Result>,
): Action<Schema, Result, Args> {
  if (!isStandardSchema(declaration?.input)) throw new TypeError('An action input must be a Standard Schema.')
  if (typeof declaration.handler !== 'function') throw new TypeError('An action handler must be a function.')

  const declared = Object.freeze({ input: declaration.input, handler: declaration.handler })
  declaredActions.add(declared)

  return declared
}

/** The server binds actions with its own erased argument type, as it does for loaders. */
export function isAction<Args>(value: unknown): value is Action<StandardSchemaV1, unknown, Args> {
  return typeof value === 'object' && value !== null && declaredActions.has(value)
}
