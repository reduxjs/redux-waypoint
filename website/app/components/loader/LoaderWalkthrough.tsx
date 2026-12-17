import type { ReactNode } from 'react'

import { useCallback } from 'react'

import Walkthrough from '../walkthrough/Walkthrough'
import { animateLoader } from './animation'

export default function LoaderWalkthrough({ titles, children }: { titles: string[]; children: ReactNode }) {
  const animate = useCallback((scene: HTMLElement) => animateLoader(scene, titles), [titles])

  return (
    <Walkthrough
      className="loader-demo"
      file="routes/books.tsx"
      label="How a loader supplies data to a route"
      caption="The component renders the book list."
      routes={['return', 'data', ...titles.map((_, index) => `book-${index}`)]}
      animate={animate}
    >
      {children}
      {titles.map((title) => (
        <span className="traveling-title" aria-hidden="true" key={title}>
          {title}
        </span>
      ))}
    </Walkthrough>
  )
}
