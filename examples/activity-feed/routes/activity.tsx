import type { ActionArgs, LoaderArgs, RequestMiddleware, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { Activity as ActivityItem } from '../feed.server'
import type { AppStore } from '../store'

import { action, createContextKey, Form, response } from '@reduxjs/waypoint'
import { useFormStatus } from 'react-dom'
import { useDispatch } from 'react-redux'

import { authorIdsOf, feedApi, useGetActivityInfiniteQuery, useGetAuthorsQuery } from '../feed-api'
import { hasProject, postActivity } from '../feed.server'

type Module = typeof import('./activity')

const currentProject = createContextKey<string>('current project')

/** Answer 404 for a project that doesn't exist, before the loader asks the API for its feed. */
export const middleware: RequestMiddleware<Module>[] = [
  ({ params, context }) => {
    if (!params.projectId || !hasProject(params.projectId)) return new Response('Unknown project', { status: 404 })

    context.set(currentProject, params.projectId)
  },
]

/**
 * Load the first page of activity and its authors on the server. Waypoint delivers both cache entries with the page,
 * so the browser's hooks start with them.
 */
export function loader({ context, store }: LoaderArgs<Module, AppStore>) {
  const projectId = context.get(currentProject)
  const feedLoaded = store
    .dispatch(feedApi.endpoints.getActivity.initiate(projectId))
    .unwrap()
    .then(({ pages }) => store.dispatch(feedApi.endpoints.getAuthors.initiate(authorIdsOf(pages[0]!.items))).unwrap())

  return { projectId, feedLoaded: feedLoaded.then(() => {}) }
}

/** Show the page once the first page of activity and its authors are in the cache. */
export function select(_state: unknown, { loaderData, read }: SelectArgs<Module>) {
  read(loaderData.feedLoaded)

  return {}
}

export const actions = {
  post: action({
    preserve: ['text'],
    // The feed below loads through RTK Query, so the page invalidates its cache instead of reloading the route.
    revalidate: false,
    handler(input: { text: string }, { context }: ActionArgs<Module>) {
      const text = typeof input?.text === 'string' ? input.text.trim() : ''
      if (!text || text.length > 200) {
        const message = text ? 'Use at most 200 characters.' : 'Write an update.'
        return response({ issues: [{ path: ['text'], message }] }, { status: 'unprocessable_content' })
      }

      postActivity(context.get(currentProject), text)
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

export default function Activity({ loaderData, actions }: RouteProps<Module>) {
  const dispatch = useDispatch()
  const { data, hasNextPage, fetchNextPage, isFetchingNextPage } = useGetActivityInfiniteQuery(loaderData.projectId)

  return (
    <>
      <h2>Activity for {loaderData.projectId}</h2>
      <Form
        action={actions.post}
        onResult={(result) => {
          if (result.status === 'success') {
            dispatch(feedApi.util.invalidateTags([{ type: 'Activity', id: loaderData.projectId }]))
          }
        }}
      >
        {(result) => (
          <>
            <input
              name="text"
              aria-label="Update"
              placeholder="What did you work on?"
              defaultValue={result?.status === 'invalid' ? result.values.text : ''}
            />{' '}
            <PostButton />
            {result?.status === 'invalid' && (
              <p role="alert">{result.issues.map((issue) => issue.message).join(' ')}</p>
            )}
            {result?.status === 'failed' && <p role="alert">Posting failed.</p>}
            {result?.status === 'unanswered' && (
              <p role="alert">The server didn't answer. Your update may still have posted.</p>
            )}
          </>
        )}
      </Form>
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
