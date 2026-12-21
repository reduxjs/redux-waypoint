import { action, response } from '@reduxjs/waypoint'

export const routeId = 'todos'

export const middleware: Route.Middleware[] = [
  ({ params, request }: Route.MiddlewareArgs, next) => (params.id ? next() : Response.redirect(request.url)),
]

export async function loader({ params }: Route.LoaderArgs) {
  if (!params.id) return new Response(null, { status: 404 })

  return response({ title: params.id, count: Promise.resolve(3) })
}

export function select(state: { filter: string }, { loaderData, read }: Route.SelectArgs) {
  return { heading: loaderData.title + state.filter, total: read(loaderData.count), later: Promise.resolve(true) }
}

export const actions = {
  setDone: action({
    preserve: ['id'],
    handler(input: { id: string; done: boolean }, { request }: Route.ActionArgs) {
      if (!input.id) return Response.redirect(request.url)

      return { updated: input.done }
    },
  }),
}

type TodoItemProps = { setDone: Route.Action<'setDone'> }

function TodoItem({ setDone }: TodoItemProps) {
  return <button onClick={() => setDone({ id: '1', done: true })}>Done</button>
}

export function Pending({ params }: Route.PendingProps) {
  return <p>{params.id}</p>
}

export function ErrorBoundary({ error, retry }: Route.ErrorBoundaryProps) {
  return <button onClick={retry}>{error.message}</button>
}

// The view still has its original loader annotation after adding select and actions.
export default function Todos({ data, actions, loaderData }: Route.Props<typeof loader>) {
  // @ts-expect-error A selector replaces the loader's fields in data.
  void data.title
  // @ts-expect-error The raw loader field is deferred.
  loaderData.count.toFixed()
  // @ts-expect-error The handler requires a boolean.
  void actions.setDone({ id: '1', done: 1 })

  return (
    <section title={data.heading}>
      {data.total.toFixed()}
      <TodoItem setDone={actions.setDone} />
    </section>
  )
}

// @ts-expect-error Action names come from this module.
export type UnknownAction = Route.Action<'remove'>
