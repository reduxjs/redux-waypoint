/**
 * The todo list lives in this server's memory, so it resets when the server restarts. A real application would use
 * a database here. The `.server` suffix keeps this module out of the browser.
 */
export type Todo = { id: string; title: string; done: boolean }

const todos: Todo[] = [
  { id: '1', title: 'Read the Waypoint README', done: true },
  { id: '2', title: 'Add a todo of your own', done: false },
  { id: '3', title: 'Open a todo to see its page', done: false },
]

let nextId = todos.length + 1

export function listTodos(): Todo[] {
  return structuredClone(todos)
}

export function findTodo(id: string): Todo | null {
  const todo = todos.find((todo) => todo.id === id)
  return todo ? structuredClone(todo) : null
}

export function addTodo(title: string) {
  todos.push({ id: String(nextId++), title, done: false })
}

export function setDone(id: string, done: boolean) {
  const todo = todos.find((todo) => todo.id === id)
  if (todo) todo.done = done
}

export function removeTodo(id: string) {
  const index = todos.findIndex((todo) => todo.id === id)
  if (index !== -1) todos.splice(index, 1)
}
