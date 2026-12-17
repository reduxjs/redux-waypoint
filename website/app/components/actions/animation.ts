import type { Book } from '../../snippets/books'

import { timeline } from '../walkthrough/timeline'
import { connect } from './paths'

const press = 1450
const submit = 2850
const handle = 4650
const saved = 6050
const revalidate = 7200
const receive = 9450
const render = 11100
const complete = 12800
const duration = 15400

/** Replay the successful submission locally. A server write and a refreshed view are separate milestones. */
export function animateAction(scene: HTMLElement, selected: Book, clicked: boolean) {
  const steps = [
    { at: 0, caption: 'The list shows three unread books.' },
    { at: press, still: press + 800, caption: `Mark “${selected.title}” as read.` },
    { at: submit, caption: `Form submits { "id": "${selected.id}" } to markRead.` },
    { at: handle, caption: 'The action marks the book as read.' },
    { at: saved, caption: 'Saved on the server. The list hasn’t changed.' },
    { at: revalidate, caption: 'Waypoint automatically runs the loader again.' },
    { at: receive, caption: 'The loader returns two unread books.' },
    { at: render, still: render + 800, caption: 'The component receives the new data.' },
    { at: complete, caption: 'The list and unread count update together.' },
  ]

  const { tracks, animate, show, active, clear, expression, highlightLine, travel, trace } = timeline(scene, duration)
  const update = render + 1100
  const button = scene.querySelector<HTMLButtonElement>(`[data-book="${selected.id}"]`)!
  const row = button.closest('li')!
  const result = scene.querySelector<HTMLElement>('.loader-result pre')!
  const id = expression(`id-${selected.id}`)
  const object = id.closest<HTMLElement>('.line')!
  const list = scene.querySelector<HTMLElement>('.unread-slot')!
  const count = list.querySelector('.unread-count')!

  function highlight(name: string, start: number, end: number) {
    const token = expression(name)
    highlightLine(token, start, end)
    show(token, start, end, active, clear)
  }

  const visible = { opacity: 1, visibility: 'visible' }
  const hidden = { opacity: 0, visibility: 'hidden' }

  // First trace the hidden input back to the action. Keep the row pending through revalidation.
  show(row, press, submit + 650, active, clear)
  show(object, press, submit + 650, active, clear)
  show(id, press + 250, submit + 650, active, clear)
  show(button, press, press + 500, { scale: '0.91' }, { scale: '1' })
  show(button.firstElementChild!, submit, duration, hidden, visible)
  show(button.lastElementChild!, submit, update + 250, visible, hidden)
  highlight('field', press + 300, submit + 650)
  highlight('form', press + 500, handle)
  trace('submit', press + 500, submit + 300, 0)
  trace('action', submit + 350, handle, 0)
  travel(scene.querySelector('.traveling-title')!, submit - 250, handle + 1000)

  highlight('action', handle - 300, handle + 550)
  highlight('handler', handle, handle + 800)
  highlight('save', handle + 500, revalidate + 950)
  show(expression('input'), handle + 500, saved, active, clear)
  show(scene.querySelector('.saved')!, saved, revalidate, visible, hidden)

  // The action has finished. Waypoint now reruns the loader without a call in the handler.
  show(scene.querySelector('.refreshing')!, revalidate, receive, visible, hidden)
  trace('revalidate', revalidate, revalidate + 1400, 0, 850)
  highlight('loader', revalidate + 850, revalidate + 1800)
  highlight('wait', revalidate + 1550, receive + 450)
  trace('return', receive - 250, receive + 450, 0)
  trace('data', receive + 1050, render + 100, 0)
  highlight('prop', render - 250, render + 700)
  highlight('map', render + 400, complete)
  trace('list', render + 450, render + 1200)

  // Collapse the data first. Restore the initial state only while the two views have faded out.
  const reset = duration - 450

  function change(target: Element, at: number, before: Keyframe, after: Keyframe, length = 320) {
    animate(target, [
      [0, before],
      [at, before],
      [at + length, after],
      [reset, after],
      [reset + 20, before],
      [duration, before],
    ])
  }

  function remove(container: HTMLElement, entry: HTMLElement, at: number) {
    entry.dataset.selected = ''
    change(entry, at, visible, hidden)
    change(container, at + 200, { '--removed': 0 }, { '--removed': 1 }, 480)
    show(container, reset - 350, reset + 370, { opacity: 0 }, { opacity: 1 }, 350)
  }

  remove(result, object, receive + 400)
  if (!row.nextElementSibling) change(expression('separator'), receive + 400, visible, hidden)
  remove(list, row, update)

  // Swap the centered digits halfway through the row fade. Only the badge pulses.
  const swap = update + 160
  change(count.firstElementChild!, swap, visible, hidden, 0)
  change(count.lastElementChild!, swap, hidden, visible, 0)
  show(count, update, complete + 600, { scale: '1.2' }, { scale: '1' })
  show(list.querySelector('h3')!, update, complete + 700, active, clear)

  const disconnect = connect(scene, row, object)
  return {
    reducedStep: 0,
    startStep: clicked ? 1 : 0,
    steps,
    tracks,
    duration,
    disconnect() {
      disconnect()
      delete row.dataset.selected
      delete object.dataset.selected
    },
  }
}
