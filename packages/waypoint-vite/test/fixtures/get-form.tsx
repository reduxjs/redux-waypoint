import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import type { State } from './presentation-store'

import { Form, useNavigation } from '@reduxjs/waypoint'
import { useEffect, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'

type Module = typeof import('./get-form')

export function loader({ search }: LoaderArgs) {
  return { query: JSON.stringify(search), showNamedFields: search.fields !== undefined }
}

/** The layout and its child share this module. Only the layout should keep its state between pages. */
export default function Catalog({ children, data }: RouteProps<Module>) {
  const [hydrated, setHydrated] = useState(false)
  const [submissions, setSubmissions] = useState(0)
  const navigation = useNavigation()
  const note = useSelector((state: State) => state.note)
  const dispatch = useDispatch()

  useEffect(() => setHydrated(true), [])

  if (!children && data.showNamedFields) {
    return (
      <Form method="get" action="../products#results">
        <input name="action" defaultValue="/ignored" />
        <input name="method" defaultValue="post" />
        <input name="target" defaultValue="_blank" />
        <input name="getAttribute" defaultValue="value" />
        <button id="submit-fields">Submit named fields</button>
      </Form>
    )
  }

  if (!children) return <output id="results">{data.query}</output>

  return (
    <main data-hydrated={hydrated}>
      <link rel="icon" href="data:," />
      <button id="edit-note" onClick={() => dispatch({ type: 'edited' })}>
        Edit note
      </button>
      <p id="note">{note}</p>
      <p id="pending">
        {navigation.action} {navigation.destination}
      </p>
      <p id="submits">{submissions}</p>
      <Form
        method="get"
        action="./products?discard=1#results"
        onSubmit={(event) => {
          setSubmissions((count) => count + 1)
          if (event.nativeEvent.submitter?.id === 'prevent') event.preventDefault()
        }}
      >
        <input type="search" name="q" required />
        <input type="checkbox" name="tag" value="a" defaultChecked />
        <input name="empty" />
        <input type="checkbox" name="tag" value="b" />
        <input name="ignored" disabled />
        <textarea name="note" defaultValue={'a\nb'} />
        <button name="tag" value="c">
          Search
        </button>
        <button id="prevent" formNoValidate>
          Prevent
        </button>
        <button formAction="/shops/us/products?old#new" formMethod="get" formNoValidate>
          Override
        </button>
        <button formTarget="_blank" formNoValidate>
          New tab
        </button>
        <button formAction="/post" formMethod="post" formNoValidate>
          Post
        </button>
      </Form>
      <Form method="get" replace>
        <input name="filter" />
        <button>Filter</button>
      </Form>
      <Form method="get" action="./products?ignored#clear">
        <button>Clear</button>
      </Form>
      <Form method="get" action="https://external.example/search">
        <input name="action" defaultValue="find" />
        <button>External</button>
      </Form>
      {children}
    </main>
  )
}
