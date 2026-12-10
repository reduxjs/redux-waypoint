import type { RouteProps } from '@reduxjs/waypoint'

import type { AppState } from '../store'

import { Link, useNavigation } from '@reduxjs/waypoint'
import { useEffect, useRef, useState } from 'react'
import { useSelector } from 'react-redux'

const styles = `
  body { font-family: system-ui, sans-serif; max-width: 36rem; margin: 2rem auto; padding: 0 1rem; line-height: 1.5; }
  ul { padding: 0; list-style: none; }
  li { display: flex; gap: 0.5rem; align-items: center; padding: 0.25rem 0; }
  .done { text-decoration: line-through; color: gray; }
  .announcer { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  [role="alert"] { color: firebrick; }
`

/** Announce the page that actually committed, including Back and Forward visits. */
function RouteAnnouncer() {
  const navigation = useNavigation()
  const pathname = useSelector((state: AppState) => state.waypoint.pathname)
  const previous = useRef(pathname)
  const [message, announce] = useState('')

  useEffect(() => {
    if (previous.current === pathname) return

    previous.current = pathname
    const title = document.querySelector('main h2')?.textContent
    announce(title ?? (pathname === '/' ? 'Todo list' : 'Todo details'))
  }, [pathname])

  const loadingPage = navigation.state === 'loading' && navigation.action !== 'revalidate'

  return (
    <p className={loadingPage ? undefined : 'announcer'} role="status">
      {loadingPage ? `Loading ${navigation.destination}…` : message}
    </p>
  )
}

/** The root layout wraps every page and stays mounted while visitors move between them. */
export default function Root({ children }: RouteProps<typeof import('./root')>) {
  return (
    <>
      <title>Todos · Redux Waypoint</title>
      <link rel="icon" href="data:," />
      <style>{styles}</style>
      <header>
        <h1>
          <Link to="/">Todos</Link>
        </h1>
        <RouteAnnouncer />
      </header>
      <main>{children}</main>
    </>
  )
}
