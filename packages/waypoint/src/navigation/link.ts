import type { ComponentPropsWithRef, MouseEvent, ReactElement } from 'react'

import type { Destination, DestinationOptions } from './destination'

import { createElement, useContext } from 'react'

import { destinationHref } from './destination'
import { NavigationContext } from './navigation-context'
import { RouteLocationContext } from './route-location-context'

type AnchorProps = Omit<ComponentPropsWithRef<'a'>, 'href'>

/**
 * Props for Link and wrappers that infer their path parameters from `to`. Forward the props together so TypeScript
 * keeps the relationship between a template and its required parameters.
 *
 * @example
 * function ButtonLink<const To extends string>(props: LinkProps<To>) {
 *   return <Link {...props} className="button" />
 * }
 */
export type LinkProps<To extends string> = AnchorProps & { to: Destination<To> } & DestinationOptions<NoInfer<To>>

/** A real anchor with route-relative resolution and optional typed parameters for absolute path templates. */
export function Link<const To extends string>({
  to,
  params,
  search,
  replace,
  scroll,
  onClick,
  ...anchorProps
}: LinkProps<To>): ReactElement {
  const controller = useContext(NavigationContext)
  const location = useContext(RouteLocationContext)
  const href = destinationHref(to, { params, search }, location)

  /** Give the caller's onClick a chance to prevent navigation before Waypoint handles the link. */
  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    onClick?.(event)
    if (!event.defaultPrevented) controller?.follow(event, replace ?? false, scroll)
  }

  return createElement('a', { ...anchorProps, href, onClick: handleClick })
}
