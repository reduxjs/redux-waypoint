import type { ActionArgs, LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { action, Link, response } from '@reduxjs/waypoint'

import { findTodo, removeTodo } from '../todos.server'

type Module = typeof import('./todo')

export function loader({ params }: LoaderArgs<Module>) {
  const todo = params.id && findTodo(params.id)
  if (!todo) return response({ todo: null }, { status: 404 })

  return { todo }
}

export const actions = {
  remove: action({
    handler(_input, { params, request }: ActionArgs<Module>) {
      if (params.id) removeTodo(params.id)

      // Answering with a redirect sends the browser back to the list, which loads without the removed todo.
      throw Response.redirect(new URL('/', request.url), 303)
    },
  }),
}

export default function Todo({ data, actions }: RouteProps<Module>) {
  if (!data.todo) {
    return (
      <>
        <p>There's no todo here. It may have been removed.</p>
        <Link to="/">Back to the list</Link>
      </>
    )
  }

  return (
    <article>
      <h2>{data.todo.title}</h2>
      <p>{data.todo.done ? 'Done.' : 'Not done yet.'}</p>
      <button onClick={() => actions.remove()}>Remove</button> <Link to="/">Back to the list</Link>
    </article>
  )
}
