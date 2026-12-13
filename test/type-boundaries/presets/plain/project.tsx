import type { readProject } from './project.server'

import { Link } from '@reduxjs/waypoint'

// @ts-expect-error Installing @types/node for the referenced project must not add Node globals here.
process.cwd()

// @ts-expect-error Strict null checking is on by default.
export const invalid: string = null

// Both extra strictness checks are opt-in.
export const options: { title?: string } = { title: undefined }

export const first: string = ['home'][0]

export default function Project({ id, title }: ReturnType<typeof readProject>) {
  // @ts-expect-error The Node declaration gives id the type string.
  id.toFixed()

  return (
    <Link
      to="/projects/:id"
      params={{ id }}
      onClick={(event) => {
        document.title = event.currentTarget.href
        for (const link of document.querySelectorAll('a')) link.blur()

        // @ts-expect-error React infers an anchor for this handler.
        event.currentTarget.disabled = true
      }}
    >
      {title}
    </Link>
  )
}
