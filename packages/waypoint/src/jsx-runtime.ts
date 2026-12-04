import type * as React from 'react'

import type { ManagedAttributes } from './modules/module-types'

export { jsx, jsxs, Fragment } from 'react/jsx-runtime'

/** React's JSX types, except that managed components accept only their caller inputs at a JSX call site. */
export declare namespace JSX {
  export type Element = React.JSX.Element
  export type ElementType = React.JSX.ElementType
  export type ElementClass = React.JSX.ElementClass
  export type ElementAttributesProperty = React.JSX.ElementAttributesProperty
  export type ElementChildrenAttribute = React.JSX.ElementChildrenAttribute
  export type IntrinsicAttributes = React.JSX.IntrinsicAttributes
  export type IntrinsicClassAttributes<T> = React.JSX.IntrinsicClassAttributes<T>
  export type IntrinsicElements = React.JSX.IntrinsicElements

  export type LibraryManagedAttributes<Component, Props> = ManagedAttributes<Component, Props>
}
