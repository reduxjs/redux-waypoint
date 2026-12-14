import type { RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppState } from '../store'
import type { Todo } from '../todos.server'

import { action, Form, Link, response, useAction } from '@reduxjs/waypoint'
import { useDispatch } from 'react-redux'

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
    // After an invalid submission, the form shows the title again so the visitor can fix it.
    preserve: ['title'],
    handler(input: { title: string }) {
      const title = typeof input?.title === 'string' ? input.title.trim() : ''
      if (!title || title.length > 80) {
        const message = title ? 'Use at most 80 characters.' : 'Enter a title.'
        return response({ issues: [{ path: ['title'], message }] }, { status: 'unprocessable_content' })
      }

      addTodo(title)
    },
  }),
  setDone: action({
    handler(input: { id: string; done: boolean }) {
      if (typeof input?.id !== 'string' || typeof input.done !== 'boolean') {
        return response({ issues: [{ message: 'Invalid todo update.' }] }, { status: 'unprocessable_content' })
      }

      setDone(input.id, input.done)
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

/** Each todo can change independently, even while another row is waiting for the page to refresh. */
function ToggleTodo({ todo, setDone }: { todo: Todo; setDone: RouteProps<Module>['actions']['setDone'] }) {
  const { submit, pending, result } = useAction(setDone)

  return (
    <>
      <button disabled={pending} onClick={() => submit({ id: todo.id, done: !todo.done })}>
        {pending ? 'Saving…' : todo.done ? 'Undo' : 'Done'}
      </button>
      {result?.status === 'invalid' && <span role="alert">{result.issues[0]?.message}</span>}
      {result?.status === 'failed' && <span role="alert">Could not update this todo ({result.code}).</span>}
      {result?.status === 'unanswered' && <span role="alert">Refresh the page to check whether the change saved.</span>}
    </>
  )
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
              defaultValue={result?.status === 'invalid' ? (result.values.title ?? '') : ''}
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
            <ToggleTodo todo={todo} setDone={actions.setDone} />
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
