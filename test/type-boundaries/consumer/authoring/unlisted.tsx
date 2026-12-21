import type { Equal, Expect } from '../assert.js'

export type Params = Expect<Equal<Route.Props['params'][string], string | undefined>>
export type Store = Expect<Equal<Route.LoaderArgs<{ count: number }>['store'], { count: number }>>
export type RequestType = Expect<Equal<Route.ActionArgs['request'], Request>>
export type Id = Expect<Equal<Route.MiddlewareArgs['params'][string], string | undefined>>
export type Retry = Expect<Equal<Component.ErrorBoundaryProps['retry'], (() => void) | undefined>>

export function Draft({ params, search, children, data, actions }: Route.Props) {
  // @ts-expect-error The todos augmentation cannot supply data in a new file.
  void data.heading
  // @ts-expect-error Unknown actions are not callable.
  void actions.setDone({})

  return (
    <p title={params.id}>
      {String(search.query)}
      {children}
    </p>
  )
}

export function loader({ props }: Component.LoaderArgs) {
  // @ts-expect-error Unknown caller fields require an explicit local type.
  void props.amount
  return { count: 1 }
}

export function select(_state: unknown, { read, props, loaderData }: Component.SelectArgs) {
  // @ts-expect-error A new module has no known caller inputs.
  void props.amount
  // @ts-expect-error An unbound loader cannot supply arbitrary fields.
  void loaderData.count

  return { total: read(Promise.resolve(1)) }
}

export function DraftCard({ params, data }: Component.Props) {
  // @ts-expect-error No inferred fields without a declaration or explicit local type.
  void data.total
  return <span>{params.id}</span>
}

void (<DraftCard />)
// @ts-expect-error The JSX boundary also applies before discovery.
void (<DraftCard data={{}} />)

export function call(setDone: Route.Action<'setDone'>) {
  // @ts-expect-error An unbound action has no known input or result.
  void setDone()
}
