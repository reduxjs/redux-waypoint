import type { ActionArgs, RouteProps } from '@reduxjs/waypoint'

import { action, response } from '@reduxjs/waypoint'

type Module = typeof import('./renamable')

export const actions = {
  rename: action({
    async handler(input: { name: string; pinned?: boolean }, { params }: ActionArgs<Module>) {
      if (!input?.name) return response({ issues: [{ message: 'Enter a name.' }] }, { status: 'unprocessable_content' })

      return { id: Number(params.id), name: input.name, pinned: input.pinned ?? false }
    },
  }),
  download: action({
    handler: () => new Response('Exported'),
  }),
  save: action({
    async handler(leave: boolean) {
      if (leave) return Response.redirect('https://example.com/')
      return { saved: true }
    },
  }),
  archive: action({
    handler() {},
  }),
  // The caller shows the note itself, so the page doesn't refresh.
  note: action({
    revalidate: false,
    handler: ({ text }: { text: string }) => ({ text }),
  }),
}

export default function Renamable({ actions }: RouteProps<Module>) {
  return <button onClick={() => void actions.rename({ name: 'Renamed' })}>Rename</button>
}
