import type { ActionArgs, LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { action, Link, response } from '@reduxjs/waypoint'
import { z } from 'zod'

import { findTodo, removeTodo } from '../todos.server'

type Module = typeof import('./todo')

/** The `:id` in this route's path. A schema validates it before the loader runs. */
export const params = z.object({ id: z.string() })

export function loader({ params }: LoaderArgs<Module>) {
  const todo = findTodo(params.id)
  if (!todo) return response({ todo: null }, { status: 404 })

  return { todo }
}

export const actions = {
  remove: action({
    // This action takes no input, so the browser calls it as `actions.remove()`.
    input: z.undefined(),
    handler(_input, { params, request }: ActionArgs<Module>) {
      removeTodo(params.id)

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
