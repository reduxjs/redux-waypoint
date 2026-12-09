import type { ReactNode, RefObject } from 'react'

import { Component, createElement, Fragment } from 'react'

/** Only the host form and control properties used during a browser commit. */
type Control = {
  tagName: string
  type?: string
  name?: string
  id: string
  value?: string
  closest(selector: 'form'): HostForm | null
  isConnected: boolean
  focus(options: { preventScroll: boolean }): void
}

type HostForm = {
  elements: ArrayLike<Control>
  ownerDocument: { activeElement: unknown; body: unknown }
  isConnected: boolean
}

type Props = {
  form: RefObject<HTMLFormElement | null>
  resetKey: number
  restoreFocus: boolean
  children?: ReactNode
}

type FocusSnapshot = { form: HostForm; control: Control; occurrence: number; count: number }

/** Radio choices and submit buttons can have the same name but represent different submitted values. */
function correspondingControls(form: HostForm, control: Control) {
  const hasChoiceValue = control.tagName === 'BUTTON' || ['radio', 'checkbox', 'submit'].includes(control.type ?? '')
  // form.elements also lists controls elsewhere in the document that name this form. Only its children remount.
  return Array.from(form.elements).filter(
    (field) =>
      field.closest('form') === form &&
      field.tagName === control.tagName &&
      field.type === control.type &&
      field.id === control.id &&
      field.name === control.name &&
      (!hasChoiceValue || field.value === control.value),
  )
}

/**
 * Take the focus snapshot just before React removes the old fields. A submission can wait for a refresh or a
 * navigation, and the user can move focus at any point before this commit.
 */
export class ResettableFields extends Component<Props> {
  override getSnapshotBeforeUpdate(previous: Props): FocusSnapshot | null {
    if (!this.props.restoreFocus || previous.resetKey === this.props.resetKey) return null

    const form = this.props.form.current as HostForm | null
    if (!form) return null

    const active = form.ownerDocument.activeElement
    const control = Array.from(form.elements).find((field) => field === active)
    if (!control || control.closest('form') !== form) return null

    const peers = correspondingControls(form, control)
    return { form, control, occurrence: peers.indexOf(control), count: peers.length }
  }

  override componentDidUpdate(_previous: Props, _state: unknown, snapshot: FocusSnapshot | null) {
    if (!snapshot) return

    const { form, control, occurrence, count } = snapshot
    const document = form.ownerDocument
    if (!form.isConnected || control.isConnected || document.activeElement !== document.body) return

    // If indistinguishable fields were added or removed, the old occurrence can now refer to another field.
    const peers = correspondingControls(form, control)
    if (peers.length === count) peers[occurrence]?.focus({ preventScroll: true })
  }

  override render() {
    return createElement(Fragment, { key: this.props.resetKey }, this.props.children)
  }
}
