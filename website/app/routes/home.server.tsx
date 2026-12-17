import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { documentAttributes } from '@reduxjs/waypoint'

import { site, siteName, socialMeta } from '../../shared/metadata'
import Code from '../components/Code.server'
import LoaderDemo from '../components/loader/LoaderDemo.server'
import MapIllustration from '../components/MapIllustration.server'
import { Footer, Header } from '../components/Navigation.server'
import StoreDiagram from '../components/StoreDiagram.server'
import { features, learn, topics } from '../links'
import '../site.css'

type Module = typeof import('./home.server')

const title = `${siteName} | Full-stack React, powered by Redux.`
const description = 'Build React apps with routing, server-side data loading, and a Redux store that’s ready to use.'

export function loader({ context }: LoaderArgs) {
  const theme = String(context.get(documentAttributes).html?.['data-theme'] ?? 'system')
  const books = [
    { id: 1, title: 'Eversion' },
    { id: 2, title: 'Chasm City' },
    { id: 3, title: 'Revelation Space' },
  ]

  return { theme, books }
}

export default function Home({ data }: RouteProps<Module>) {
  return (
    <>
      <title>{title}</title>
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <meta name="description" content={description} />
      <meta name="robots" content={import.meta.env.WAYPOINT_PREVIEW ? 'noindex' : 'max-image-preview:large'} />
      <link rel="canonical" href={site} />
      <meta property="og:type" content="website" />
      <meta property="og:site_name" content={siteName} />
      <meta property="og:url" content={site} />
      <meta property="og:locale" content="en_US" />
      <meta property="og:title" content={title} />
      <meta property="og:description" content={description} />
      <meta name="twitter:card" content="summary_large_image" />
      {socialMeta(title, description).map((attrs) => (
        <meta key={attrs.name ?? attrs.property} {...attrs} />
      ))}
      <link rel="icon" href="/redux-waypoint-compass.svg" />

      <Header theme={data.theme} />
      <main id="main">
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
                Define a <code>loader</code> alongside your route component. Waypoint runs it on the server and passes
                the result to the component as the <code>data</code> prop.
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
                Each book on your unread list has a “Mark as read” button. Clicking it sends the book’s ID to the{' '}
                <code>markRead</code> server action.
              </p>
              <p>
                Pass the action to Waypoint’s <code>&lt;Form&gt;</code> and include the ID as a hidden field. The form
                works even before JavaScript loads.
              </p>
            </div>
            <Code file="routes/unread.tsx" />
            <div>
              <p>
                By default, once the action saves the change, Waypoint reruns the route’s loader. The book disappears
                from the unread list without you having to update component state.
              </p>
              <a href={topics.actions}>Learn about actions →</a>
            </div>
          </section>

          <section id="rendering">
            <div>
              <h2>Render your page as data loads</h2>
              <p>
                A reader can start browsing a book’s description while the reviews are still loading. With React Server
                Components (RSC), you can render the book details on the server and use a client component for an
                interactive “Save to list” button.
              </p>
              <p>
                With Waypoint, it’s simple to deal with data loading. Give the managed component <code>Reviews</code>{' '}
                its own loader and export a <code>Pending</code> component to show while the reviews load. That’s it.
              </p>
            </div>
            <Code file="components/Reviews.tsx" />
            <div>
              <p>
                Waypoint shows “Loading reviews…” while <code>getReviews()</code> resolves. Once the reviews are loaded,
                Waypoint automatically updates your component with the new data.
              </p>
              <a href={topics.rendering}>Learn about progressive rendering →</a>
            </div>
          </section>

          <section id="redux">
            <div>
              <h2>Powered by Redux</h2>
              <p>
                Waypoint creates a Redux store to manage navigation and route data. You can use that same store for your
                own application state.
              </p>
              <p>
                For example, a “Recently viewed” sidebar can follow readers from page to page. Add a Redux Toolkit slice
                that keeps the most recent books they opened.
              </p>
            </div>
            <StoreDiagram />
            <div>
              <p>Dispatch an action when a reader opens a book, then use a selector to read the list in the sidebar.</p>
              <p>If multiple pages need the same data from an API, you can share cached results with RTK Query.</p>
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
      </main>
      <Footer />
    </>
  )
}
