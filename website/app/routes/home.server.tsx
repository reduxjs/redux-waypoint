import type { RouteProps } from '@reduxjs/waypoint'

import { siteName } from '../../shared/metadata'
import ActionDemo from '../components/actions/ActionDemo.server'
import { StoreCode } from '../components/Code.server'
import CursorDemo from '../components/cursors/CursorDemo'
import CursorTools from '../components/cursors/CursorTools'
import LoaderDemo from '../components/loader/LoaderDemo.server'
import MapIllustration from '../components/MapIllustration.server'
import Metadata from '../components/Metadata.server'
import RenderingDemo from '../components/rendering/RenderingDemo.server'
import { features, learn, topics } from '../links'

type Module = typeof import('./home.server')

const title = `${siteName} | Full-stack React, powered by Redux.`
const description = 'Build React apps with routing, server-side data loading, and a Redux store that’s ready to use.'

export function loader() {
  const books = [
    { id: 1, title: 'Eversion' },
    { id: 2, title: 'Chasm City' },
    { id: 3, title: 'Revelation Space' },
  ]

  return { books }
}

export default function Home({ data }: RouteProps<Module>) {
  return (
    <>
      <Metadata path="/" title={title} description={description} />
      <section className="hero">
        <div className="wrap">
          <div className="intro">
            <h1>
              Redux <span>Waypoint</span>
            </h1>
            <p className="headline">Full-stack React, powered by Redux.</p>
            <p>
              {description} Waypoint connects each route to its data and keeps the page up to date when that data
              changes.
            </p>
            <div className="actions">
              <a href={learn['Getting Started']}>
                Get Started <span aria-hidden="true">→</span>
              </a>
              <a href={learn.Tutorial}>Take the Tutorial</a>
            </div>
          </div>
          <MapIllustration />
        </div>
      </section>

      <div className="wrap chapters">
        <section id="loaders">
          <div>
            <h2>Data loading built into your routes</h2>
            <p>
              Define a <code>loader</code> alongside your route component. Waypoint runs it on the server and passes the
              result to the component as the <code>data</code> prop.
            </p>
          </div>
          <LoaderDemo books={data.books} />
          <div>
            <p>
              When you navigate away and come back, Waypoint runs the loader again and updates the list without
              reloading the page.
            </p>
            <a href={topics.loaders}>Learn about loaders →</a>
          </div>
        </section>

        <section id="actions">
          <div>
            <h2>Keep your UI in sync with your data</h2>
            <p>
              Define a server action alongside your route’s <code>loader</code> and pass it to Waypoint's{' '}
              <code>&lt;Form&gt;</code>. When the form is submitted, Waypoint calls the action with the form data.
            </p>
          </div>
          <ActionDemo books={data.books} />
          <div>
            <p>
              By default, Waypoint reruns the loader when the action succeeds. The list and unread count update together
              without extra component state or a manual refresh.
            </p>
            <a href={topics.actions}>Learn about actions →</a>
          </div>
        </section>

        <section id="rendering">
          <div>
            <h2>Render your page as data loads</h2>
            <p>
              Give a component its own loader. Waypoint runs it on the server while the rest of your page stays
              interactive.
            </p>
          </div>
          <RenderingDemo book={data.books[1]!} />
          <div>
            <p>
              Rendering a <a href={topics.components}>managed component</a> like <code>Reviews</code> loads its data
              without navigating. Export <code>Pending</code> to show a placeholder just for the reviews.
            </p>
            <a href={topics.rendering}>Learn about progressive rendering →</a>
          </div>
        </section>

        <section id="redux">
          <div>
            <h2>Powered by Redux</h2>
            <p>
              Waypoint creates a Redux store for routing and data management. The cursors you see moving around this
              page come from a Redux Toolkit slice we added to that same store.
            </p>
            <p>
              Waypoint picks up <code>store.ts</code> automatically. Each time the server sends a batch of positions,
              one action updates the <code>cursors</code> slice.
            </p>
          </div>
          <figure className="listing cursor-demo">
            <figcaption>store.ts</figcaption>
            <StoreCode />
            <CursorDemo />
          </figure>
          <div>
            <p>
              Move your mouse or change your emoji. Even if you’re here alone, you can watch your row update. The
              coordinates run from 0 to 1 across the whole page.
            </p>
            <p>
              This table shows up to five visitors. Open Redux DevTools to inspect the full slice and the{' '}
              <code>cursors/positionsReceived</code> actions.
            </p>
            {!import.meta.env.WAYPOINT_PREVIEW && (
              <p>
                Other visitors can see your pointer, emoji and country code when available. Choose{' '}
                <strong>Stop sharing</strong> to disconnect.
              </p>
            )}
            <a href={topics.redux}>Explore Redux integration →</a>
          </div>
        </section>
      </div>

      <section className="wrap features" id="features">
        <h2>What else is included?</h2>
        <dl>
          {features.map(({ title, description, href }) => (
            <div key={title}>
              <dt>
                <a href={href}>{title} →</a>
              </dt>
              <dd>{description}</dd>
            </div>
          ))}
        </dl>
      </section>
      {!import.meta.env.WAYPOINT_PREVIEW && <CursorTools />}
    </>
  )
}
