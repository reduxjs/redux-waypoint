import type { RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppState } from '../store'

import { action, Form, Link } from '@reduxjs/waypoint'
import { useDispatch } from 'react-redux'
import { z } from 'zod'

import { toggleHideCompleted } from '../store'
import { addTodo, listTodos, setDone } from '../todos.server'

type Module = typeof import('./todos')

/** The loader runs on the server whenever this page is requested, and again after each action succeeds. */
export function loader() {
  return { todos: listTodos() }
}

/** Actions run on the server. The browser calls them through the component's `actions` prop. */
export const actions = {
  add: action({
    input: z.object({ title: z.string().trim().min(1, 'Enter a title.').max(80, 'Use at most 80 characters.') }),
    // After an invalid submission, the form shows the title again so the visitor can fix it.
    preserve: ['title'],
    handler({ title }) {
      addTodo(title)
    },
  }),
  setDone: action({
    input: z.object({ id: z.string(), done: z.boolean() }),
    handler({ id, done }) {
      setDone(id, done)
    },
  }),
}

/**
 * The selector combines the loader's data with the browser's Redux state. It runs again whenever either changes, and
 * the component receives its result as `data`.
 */
export function select(state: AppState, { loaderData }: SelectArgs<Module>) {
  const { hideCompleted } = state.preferences
  const { todos } = loaderData

  return {
    todos: hideCompleted ? todos.filter((todo) => !todo.done) : todos,
    remaining: todos.filter((todo) => !todo.done).length,
    hideCompleted,
  }
}

export default function Todos({ data, actions }: RouteProps<Module>) {
  const dispatch = useDispatch()

  return (
    <>
      <Form action={actions.add}>
        {(result) => (
          <>
            <input
              name="title"
              aria-label="New todo"
              placeholder="What needs doing?"
              defaultValue={result?.status === 'invalid' ? String(result.values.title ?? '') : ''}
            />{' '}
            <button>Add</button>
            {result?.status === 'invalid' && (
              <p role="alert">{result.issues.map((issue) => issue.message).join(' ')}</p>
            )}
          </>
        )}
      </Form>

      <ul>
        {data.todos.map((todo) => (
          <li key={todo.id}>
            <button onClick={() => actions.setDone({ id: todo.id, done: !todo.done })}>
              {todo.done ? 'Undo' : 'Done'}
            </button>
            <Link to="/todos/:id" params={{ id: todo.id }} className={todo.done ? 'done' : undefined}>
              {todo.title}
            </Link>
          </li>
        ))}
      </ul>

      <p>{data.remaining === 1 ? '1 todo left' : `${data.remaining} todos left`}</p>
      <label>
        <input type="checkbox" checked={data.hideCompleted} onChange={() => dispatch(toggleHideCompleted())} /> Hide
        completed todos
      </label>
    </>
  )
}
