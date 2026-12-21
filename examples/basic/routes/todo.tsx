import { action, Link, response } from '@reduxjs/waypoint'

import { findTodo, removeTodo } from '../todos.server'

export function loader({ params }: Route.LoaderArgs) {
  const todo = params.id && findTodo(params.id)
  if (!todo) return response({ todo: null }, { status: 404 })

  return { todo }
}

export const actions = {
  remove: action({
    handler(_input, { params, request }: Route.ActionArgs) {
      if (params.id) removeTodo(params.id)

      // Answering with a redirect sends the browser back to the list, which loads without the removed todo.
      throw Response.redirect(new URL('/', request.url), 303)
    },
  }),
}

export default function Todo({ data, actions }: Route.Props) {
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
