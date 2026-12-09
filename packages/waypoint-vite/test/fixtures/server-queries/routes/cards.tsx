import type { RouteProps } from '@reduxjs/waypoint'

import { useState } from 'react'

import BookCard from '../components/BookCard'

type Module = typeof import('./cards')

/** The server renders the first card. The browser loads a card it adds with a component request. */
export default function Cards(_props: RouteProps<Module>) {
  const [ids, setIds] = useState(['alpha'])

  return (
    <>
      <button onClick={() => setIds([...ids, 'beta'])}>Show beta</button>
      {ids.map((id) => (
        <BookCard key={id} id={id} />
      ))}
    </>
  )
}
