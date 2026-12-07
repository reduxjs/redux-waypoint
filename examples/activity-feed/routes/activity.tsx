import type { ActionArgs, LoaderArgs, RequestMiddleware, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { Activity as ActivityItem } from '../feed.server'
import type { AppStore } from '../store'

import { action } from '@reduxjs/waypoint'
import { useState } from 'react'
import { useFormStatus } from 'react-dom'
import { useDispatch } from 'react-redux'
import { z } from 'zod'

import { authorIdsOf, feedApi, useGetActivityInfiniteQuery, useGetAuthorsQuery } from '../feed-api'
import { hasProject, postActivity } from '../feed.server'

type Module = typeof import('./activity')

export const params = z.object({ projectId: z.string() })

/** Answer 404 for a project that doesn't exist, before the loader asks the API for its feed. */
export const middleware: RequestMiddleware<Module>[] = [
  ({ params }, next) => (hasProject(params.projectId) ? next() : new Response('Unknown project', { status: 404 })),
]

/**
 * Load the first page of activity and its authors on the server. Waypoint delivers both cache entries with the page,
 * so the browser's hooks start with them.
 */
export function loader({ params, store }: LoaderArgs<Module, AppStore>) {
  const feedLoaded = store
    .dispatch(feedApi.endpoints.getActivity.initiate(params.projectId))
    .unwrap()
    .then(({ pages }) => store.dispatch(feedApi.endpoints.getAuthors.initiate(authorIdsOf(pages[0]!.items))).unwrap())

  return { feedLoaded: feedLoaded.then(() => {}) }
}

/** Show the page once the first page of activity and its authors are in the cache. */
export function select(_state: unknown, { loaderData, read }: SelectArgs<Module>) {
  read(loaderData.feedLoaded)

  return {}
}

export const actions = {
  post: action({
    input: z.object({ text: z.string().trim().min(1, 'Write an update.').max(200, 'Use at most 200 characters.') }),
    // The feed below loads through RTK Query, so the page invalidates its cache instead of reloading the route.
    revalidate: false,
    handler({ text }, { params }: ActionArgs<Module>) {
      postActivity(params.projectId, text)
    },
  }),
}

function PostButton() {
  const { pending } = useFormStatus()

  return <button disabled={pending}>{pending ? 'Posting…' : 'Post'}</button>
}

/** One page of activity. Its authors arrive in one batched request, which other pages with the same authors reuse. */
function FeedPage({ items }: { items: ActivityItem[] }) {
  const { currentData: authors } = useGetAuthorsQuery(authorIdsOf(items))
  const nameOf = (id: string) => authors?.find((author) => author.id === id)?.name ?? '…'

  return items.map((item) => (
    <li key={item.id}>
      <strong>{nameOf(item.authorId)}</strong>: {item.text}
    </li>
  ))
}

export default function Activity({ params, actions }: RouteProps<Module>) {
  const dispatch = useDispatch()
  const [error, setError] = useState<string | null>(null)
  const { data, hasNextPage, fetchNextPage, isFetchingNextPage } = useGetActivityInfiniteQuery(params.projectId)

  async function post(form: FormData) {
    // The call rejects when no answer arrives, as after a network failure. The update may still have posted, so the
    // page doesn't send it again.
    const result = await actions.post({ text: String(form.get('text') ?? '') }).catch(() => undefined)

    if (!result) {
      setError("The server didn't answer. Your update may still have posted.")
    } else if (result.status === 'success') {
      setError(null)
      // Every loaded page of this project's feed is now out of date. RTK Query fetches them again.
      dispatch(feedApi.util.invalidateTags([{ type: 'Activity', id: params.projectId }]))
    } else {
      setError(result.status === 'invalid' ? result.issues.map((issue) => issue.message).join(' ') : 'Posting failed.')
    }
  }

  return (
    <>
      <h2>Activity for {params.projectId}</h2>
      <form action={post}>
        <input name="text" aria-label="Update" placeholder="What did you work on?" /> <PostButton />
        {error && <p role="alert">{error}</p>}
      </form>
      <ol>
        {data?.pages.map((page, index) => (
          <FeedPage key={index} items={page.items} />
        ))}
      </ol>
      {hasNextPage && (
        <button onClick={() => fetchNextPage()} disabled={isFetchingNextPage}>
          {isFetchingNextPage ? 'Loading…' : 'Load older activity'}
        </button>
      )}
    </>
  )
}
