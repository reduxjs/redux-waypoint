import type { RouteProps } from '@reduxjs/waypoint'

import { Link } from '@reduxjs/waypoint'
import { useDispatch, useSelector } from 'react-redux'

import { selectUnit, toggleUnit } from '../store'

const styles = `
  body { font-family: system-ui, sans-serif; max-width: 36rem; margin: 2rem auto; padding: 0 1rem; line-height: 1.5; }
  table { border-collapse: collapse; width: 100%; }
  th, td { text-align: left; padding: 0.25rem 0.5rem; border-bottom: 1px solid #ddd; }
`

export default function Root({ children }: RouteProps<typeof import('./root')>) {
  // Any component can read and update the same Redux store with React-Redux.
  const unit = useSelector(selectUnit)
  const dispatch = useDispatch()

  return (
    <>
      <title>Weather · Redux Waypoint</title>
      <link rel="icon" href="data:," />
      <style>{styles}</style>
      <header>
        <h1>
          <Link to="/">Weather</Link>
        </h1>
        <button onClick={() => dispatch(toggleUnit())}>Show °{unit === 'C' ? 'F' : 'C'}</button>
      </header>
      <main>{children}</main>
    </>
  )
}
