import type { ActionArgs, RouteProps } from '@reduxjs/waypoint'

import { action } from '@reduxjs/waypoint'
import { z } from 'zod'

type Module = typeof import('./renamable')

export const params = z.object({ id: z.coerce.number() })

export const actions = {
  rename: action({
    input: z.object({ name: z.string().trim().min(1), pinned: z.coerce.boolean().optional() }),
    async handler(input, { params }: ActionArgs<Module>) {
      return { id: params.id, name: input.name, pinned: input.pinned ?? false }
    },
  }),
  archive: action({
    input: z.undefined(),
    handler() {},
  }),
  // The caller shows the note itself, so the page doesn't refresh.
  note: action({
    input: z.object({ text: z.string() }),
    revalidate: false,
    handler: ({ text }) => ({ text }),
  }),
}

export default function Renamable({ actions }: RouteProps<Module>) {
  return <button onClick={() => void actions.rename({ name: 'Renamed' })}>Rename</button>
}
