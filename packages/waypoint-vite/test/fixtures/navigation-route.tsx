import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppStore, State } from './presentation-store'

import { Link, useNavigate, useNavigation, useRevalidate } from '@reduxjs/waypoint'
import { Suspense, use, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useDispatch, useSelector, useStore } from 'react-redux'

type Module = typeof import('./navigation-route')

const icon = <link rel="icon" href="data:," />

export function loader({ request, params, store }: LoaderArgs<Module, AppStore>) {
  const url = new URL(request.url)
  if (url.pathname === '/referrer') {
    return new Response(request.headers.get('Referer') ?? 'No referrer', { headers: { 'Content-Type': 'text/plain' } })
  }

  if (url.pathname === '/redirect' && url.searchParams.has('private')) {
    const target = new URL('/referrer', url)
    if (url.searchParams.get('private') === 'external') target.hostname = 'localhost'

    return new Response(null, { status: 302, headers: { Location: target.href, 'Referrer-Policy': 'no-referrer' } })
  }

  if (url.pathname === '/redirect') {
    const fragment = url.searchParams.get('fragment')
    const location = 'two/new?redirected' + (fragment === null ? '' : '#' + fragment)

    return new Response(null, { status: 302, headers: { Location: location } })
  }

  if (url.searchParams.has('write')) store.dispatch({ type: 'revised' })

  async function detail() {
    const response = await fetch(new URL('/projects/' + params.id + '/update', process.env.PROJECT_SERVICE_ORIGIN), {
      signal: request.signal,
    })
    if (!response.ok) throw new Error('Detail unavailable')

    return response.text()
  }

  return { path: url.pathname, detail: detail(), streamMarker: url.searchParams.has('anchor') }
}

export function select(state: State, { loaderData, read }: SelectArgs<Module>) {
  return {
    path: loaderData.path,
    title: state.field === 'detail' ? read(loaderData.detail) : state.title,
    note: state.note,
  }
}

export function Pending() {
  return (
    <>
      {icon}
      <p>Waiting for selected detail</p>
    </>
  )
}
export function ErrorBoundary() {
  return (
    <section>
      {icon}
      <p>Detail unavailable</p>
      <Link to="/two/new">Return to new project</Link>
    </section>
  )
}

function StreamedMarker({ detail }: { detail: Promise<string> }) {
  return <h2 id="late marker">{use(detail)}</h2>
}

export default function Route({ data, loaderData, children }: RouteProps<Module>) {
  const navigate = useNavigate()
  const navigation = useNavigation()
  const revalidate = useRevalidate()
  const store = useStore.withTypes<AppStore>()()
  const original = useRef(store)
  const preventedAnchor = useRef<HTMLAnchorElement>(null)
  const route = useSelector((state: State) => state.waypoint)
  const [count, setCount] = useState(0)
  const [mounted, setMounted] = useState(false)
  const dispatch = useDispatch()

  useEffect(() => setMounted(true), [])
  useLayoutEffect(() => {
    if (route.pathname !== data.path || store.getState().waypoint.pathname !== data.path) {
      console.error('Route state disagrees with the rendered destination')
    }
  })

  if (!children)
    return (
      <section>
        <Link to="./edit">Edit this route</Link>
        <Link to="../">Parent route</Link>
        <h1 id="loaded">{data.path}</h1>
        <button disabled={!mounted} onClick={() => setCount(count + 1)}>
          Page count {count}
        </button>
        {loaderData.streamMarker && (
          <Suspense fallback={<p>Waiting for marker</p>}>
            <div style={{ marginTop: '150vh' }}>
              <StreamedMarker detail={loaderData.detail} />
            </div>
          </Suspense>
        )}
      </section>
    )

  return (
    <main>
      {icon}
      <output id="navigation" style={{ display: 'block' }}>
        {navigation.state === 'idle' ? 'Idle' : navigation.action + ' ' + navigation.destination}
      </output>
      <Link to="./settings">Layout settings</Link>
      <Link to="?tab=details">Details query</Link>
      <Link to="#marker">Jump to marker</Link>
      <nav aria-label="Scroll destinations">
        <Link to="/two/new" scroll={false}>
          Keep scroll
        </Link>
        <button onClick={() => navigate('/one/shared', { scroll: false })}>Keep scroll with hook</button>
        <button onClick={() => navigate('?tab=first', { scroll: true })}>Start at top</button>
        <Link to="/two/new#marker">Destination marker</Link>
        <button onClick={() => navigate('/redirect#marker')}>Redirect to marker</button>
        <Link to="/redirect?fragment=loaded#marker">Override marker</Link>
        <Link to="/redirect?fragment=#marker">Clear marker</Link>
        <Link to="/redirect?fragment=marker">Introduce marker</Link>
        <Link to="/two/late?anchor#late%20marker">Streamed marker</Link>
        <button onClick={() => navigate('/two/late?anchor#absent')}>Absent marker</button>
      </nav>
      <Link to="/redirect">Redirect</Link>
      <Link to="/external-redirect">External redirect</Link>
      <Link to="/redirect?private=same-origin#marker">Private same-origin redirect</Link>
      <Link to="/redirect?private=external#marker">Private external redirect</Link>
      <div onClick={() => setCount((value) => value + 100)}>
        <Link
          to="/two/:id"
          params={{ id: 'new' }}
          onClick={(event) => {
            event.stopPropagation()
            setCount((value) => value + 1)
          }}
        >
          Stop propagation
        </Link>
      </div>
      <button
        onClick={() => navigate('/two/:id', { params: { id: 'new' }, search: { tab: 'my work' }, replace: true })}
      >
        Replace project
      </button>
      <button onClick={() => navigate('/one/:id', { params: { id: 'next' } })}>Push project</button>
      <button onClick={revalidate}>Refresh page</button>
      <Link to="/one/shared">One</Link>
      <Link to="/two/shared?write">Two</Link>
      <Link to="/two/new">New</Link>
      <Link to="/missing">Missing</Link>
      <Link to="/filtered?size=1&size=2">Invalid filter</Link>
      <Link
        to="/two/shared"
        ref={preventedAnchor}
        onClick={(event) => {
          event.preventDefault()
          if (event.currentTarget === preventedAnchor.current) setCount((value) => value + 1)
        }}
      >
        Prevented
      </Link>
      <Link to="/two/shared" target="_self">
        Target
      </Link>
      <Link to="/two/shared" download="project.html">
        Download
      </Link>
      <Link to="/one/shared" referrerPolicy="no-referrer">
        Link without referrer
      </Link>
      <Link to="https://external.example/project">External</Link>
      <button disabled={!mounted} onClick={() => setCount(count + 1)}>
        Layout count {count}
      </button>
      <button onClick={() => dispatch({ type: 'edited' })}>Edit note</button>
      <button onClick={() => dispatch({ type: 'choose/detail' })}>Read detail</button>
      <p id="note">{data.note}</p>
      <p id="title">{data.title}</p>
      <p id="store">{store === original.current ? 'Same store' : 'Replaced store'}</p>
      <p id="route">
        {route.pathname} | {route.pattern}
      </p>
      {children}
      <div style={{ height: '200vh' }} />
      <p id="marker">Page marker</p>
    </main>
  )
}
