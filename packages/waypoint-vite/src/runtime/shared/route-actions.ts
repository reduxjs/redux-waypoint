import type { ActionCall, ActionIssue, ActionOptions, ActionResult, FormFields } from '@reduxjs/waypoint'
import type { NavigationController } from '@reduxjs/waypoint/internal/navigation'

import {
  actionHeader,
  actionIdentity,
  actionResultHeader,
  actionRevalidateHeader,
  discardResponse,
  invalidStatus,
  isJsonType,
  jsonType,
  NavigationContext,
  redirectHeader,
  registerFormTarget,
} from '@reduxjs/waypoint/internal/navigation'
import { useContext, useMemo } from 'react'

/** A native form submission that failed the schema of one of the route's actions, with only its preserved fields. */
export type InvalidSubmission = { name: string; issues: readonly ActionIssue[]; values: FormFields }

/**
 * The route's client view receives its action owner ID, action names, POST URL and preserved field names.
 * A page redisplaying an invalid native submission also receives that submission's validation result.
 */
export type RouteActions = {
  owner: string
  names: readonly string[]
  url: string
  preserve?: Readonly<Record<string, readonly string[]>>
  submission?: InvalidSubmission
}

export type BoundActions = Readonly<Record<string, ActionCall<unknown, unknown>>>

function isJson(response: Response) {
  return isJsonType(response.headers.get('Content-Type'))
}

/** A Location header can only name a web address. A `javascript:` URL here would run in the page. */
export function webRedirect(response: Response) {
  const location = response.headers.get(redirectHeader)
  if (location === null) return null

  // A relative address stays on this site. The base only resolves it.
  const { protocol } = new URL(location, 'https://relative.invalid')
  return protocol === 'http:' || protocol === 'https:' ? location : null
}

/** A loading navigation by Link or Back decides where the user goes. A refresh keeps the page, so it doesn't. */
export function isNavigating(controller: NavigationController) {
  const navigation = controller.getSnapshot()
  return navigation.state === 'loading' && navigation.action !== 'revalidate'
}

/** The visit that called the action is still showing, and the user hasn't started to leave it. */
function isStillShowing(controller: NavigationController, startingVisit: object) {
  return controller.currentVisit() === startingVisit && !isNavigating(controller)
}

/**
 * A success refreshes the page unless the server says its action declines the refresh. A header that middleware
 * removed or that this version doesn't recognize keeps the refresh. The action declines only for the page that called
 * it, which shows the result itself, and only while nothing loads. A page the user moves to, or a refresh that started
 * before the answer, may have been rendered before the change.
 */
function needsRefresh(response: Response, controller: NavigationController, startingVisit: object) {
  const declined = response.headers.get(actionRevalidateHeader) === 'none'
  const settled = controller.currentVisit() === startingVisit && controller.getSnapshot().state === 'idle'

  return !declined || !settled
}

/** Wait until the page shows the action's change, unless the caller stops waiting. The answer has already arrived. */
async function untilRefreshed(refreshed: Promise<void>, signal: AbortSignal | undefined) {
  if (!signal) return refreshed
  if (signal.aborted) return

  const waiting = new AbortController()
  const stopped = new Promise<void>((resolve) => {
    signal.addEventListener('abort', () => resolve(), { once: true, signal: waiting.signal })
  })

  try {
    await Promise.race([refreshed, stopped])
  } finally {
    waiting.abort()
  }
}

/**
 * Send one action request and read Waypoint's answer. A success resolves once a page requested after the answer
 * commits, or a refresh for it fails, unless its action declines the refresh for the page that called it. A redirect
 * resolves right away, and navigates only if the visit that called the action is still showing, so a later visit to
 * the same URL doesn't follow it. A request whose answer never arrives refreshes nothing, because the handler may
 * still be running and a refresh could read the data from before its change. A success whose body doesn't arrive
 * rejects and refreshes the page, even if its action declined, since the caller can't show a result it didn't get.
 */
export async function callAction(
  controller: NavigationController,
  { owner: ownerId, url }: RouteActions,
  name: string,
  input: unknown,
  { signal }: ActionOptions = {},
): Promise<ActionResult<unknown>> {
  const startingVisit = controller.currentVisit()

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': jsonType, [actionHeader]: actionIdentity(ownerId, name) },
    body: input === undefined ? '' : JSON.stringify(input),
    // Waypoint names an action's redirect in a header. Any other redirect isn't an answer Waypoint sent.
    redirect: 'manual',
    cache: 'no-store',
    ...(signal && { signal }),
  })

  const redirect = webRedirect(response)
  if (redirect !== null) {
    // The handler may have changed data before it redirected. Count the answer before following the redirect, so the
    // redirect's own navigation answers it when it commits, and the page refreshes if nothing newer commits, as after a
    // redirect to a fragment of the current page.
    void controller.revalidateAfterAction()
    if (isStillShowing(controller, startingVisit)) controller.navigate(redirect, false)

    return { status: 'redirect', location: redirect }
  }

  const result = response.headers.get(actionResultHeader)
  if (result === 'success' && response.ok && isJson(response)) {
    // The handler finished before the server answered, so the refresh is owed even if the body never arrives. A
    // navigation that starts while the body arrives reads the change. An answer that declines the refresh leaves the
    // controller alone while its body arrives, so it neither waits for nor satisfies the refreshes that other answers
    // are owed.
    const refreshed = needsRefresh(response, controller, startingVisit) ? controller.revalidateAfterAction() : undefined
    const { data } = (await response.json().catch((error: unknown) => {
      // Without a refresh of its own, this answer's page relies on the result, which never arrived.
      if (!refreshed) void controller.revalidateAfterAction()
      throw error
    })) as { data: unknown }

    if (refreshed) await untilRefreshed(refreshed, signal)
    return { status: 'success', data }
  }

  if (result === 'invalid' && response.status === invalidStatus && isJson(response)) {
    const { issues } = (await response.json()) as { issues: ActionIssue[] }
    return { status: 'invalid', issues }
  }

  // The handler ran, but its native answer can't supply action data. Record the mutation before rejecting the call.
  if (result === 'native' && response.ok) void controller.revalidateAfterAction()

  discardResponse(response)

  if (response.status >= 400) return { status: 'failed', code: response.status }

  throw new TypeError(`Unexpected response to action "${name}" with status ${response.status}.`)
}

function requireHydration(): Promise<never> {
  return Promise.reject(new Error('Calling an action requires a hydrated Waypoint application.'))
}

/**
 * Give a route view a callable for each of its actions. Server rendering creates them, but only the browser calls.
 * Each callable can also be a Form's action, so register what the Form's HTML needs to submit it natively.
 */
export function useRouteActions(actions: RouteActions | undefined): BoundActions | undefined {
  const controller = useContext(NavigationContext)

  return useMemo(() => {
    if (!actions) return undefined

    const { owner: ownerId, url, preserve, submission } = actions

    const call = (name: string) => {
      const callable = (input?: unknown, options?: ActionOptions) =>
        controller ? callAction(controller, actions, name, input, options) : requireHydration()

      registerFormTarget(callable, {
        url,
        identity: actionIdentity(ownerId, name),
        // An action can be named like an Object.prototype member, so read only the server's own entries.
        preserve: preserve && Object.hasOwn(preserve, name) ? preserve[name]! : [],
        submission: submission?.name === name ? { status: 'invalid', ...submission } : undefined,
      })

      return callable
    }

    return Object.freeze(Object.fromEntries(actions.names.map((name) => [name, call(name)])))
  }, [controller, actions])
}
