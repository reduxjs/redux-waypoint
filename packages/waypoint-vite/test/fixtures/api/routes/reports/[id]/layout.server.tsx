import type { ReactNode } from 'react'

export * from '../../../forwarded.server'

export default function Layout({ children }: { children: ReactNode }) {
  return <article>{children}</article>
}
