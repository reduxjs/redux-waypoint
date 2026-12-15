import type { ComponentPropsWithRef, ReactElement, SubmitEvent } from 'react'

import type { Destination, NavigationOptions, PathParams } from './destination'

import { createElement, useContext } from 'react'

import { destinationHref } from './destination'
import { NavigationContext } from './navigation-context'
import { RouteLocationContext } from './route-location-context'

/** The controls supply the entire query, including repeated names that a search object cannot express. */
export type GetFormProps<To extends string> = Omit<ComponentPropsWithRef<'form'>, 'action' | 'method'> & {
  method: 'get'
  onResult?: never
} & NavigationOptions &
  ({ action?: never; params?: never } | ({ action: Destination<To> } & PathParams<NoInfer<To>>))

export function GetForm<const To extends string>({
  action,
  params,
  replace,
  scroll,
  onSubmit,
  ...attributes
}: GetFormProps<To>): ReactElement {
  const controller = useContext(NavigationContext)
  const location = useContext(RouteLocationContext)

  // Leaving action out lets the browser keep the current fragment, which the server never sees.
  const href = action === undefined ? undefined : destinationHref(action, { params }, location)

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    onSubmit?.(event)
    if (!event.defaultPrevented) controller?.submit(event, replace ?? false, scroll)
  }

  return createElement<ComponentPropsWithRef<'form'>>('form', { ...attributes, action: href, onSubmit: handleSubmit })
}
