import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { documentAttributes } from '@reduxjs/waypoint'

import { site, siteName, socialMeta } from '../../shared/metadata'
import ActionDemo from '../components/actions/ActionDemo.server'
import LoaderDemo from '../components/loader/LoaderDemo.server'
import MapIllustration from '../components/MapIllustration.server'
import { Footer, Header } from '../components/Navigation.server'
import RenderingDemo from '../components/rendering/RenderingDemo.server'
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
                Define a server action alongside your route’s <code>loader</code> and pass it to Waypoint's{' '}
                <code>&lt;Form&gt;</code>. When the form is submitted, Waypoint calls the action with the form data.
              </p>
            </div>
            <ActionDemo books={data.books} />
            <div>
              <p>
                By default, Waypoint reruns the loader when the action succeeds. The list and unread count update
                together without extra component state or a manual refresh.
              </p>
              <a href={topics.actions}>Learn about actions →</a>
            </div>
          </section>

          <section id="rendering">
            <div>
              <h2>Render your page as data loads</h2>
              <p>
                React Server Components let you render the book details on the server alongside an interactive Save
                button. Try saving the book while Waypoint loads reviews from our server. We’ve added a three-second
                delay so you can see it happen.
              </p>
            </div>
            <RenderingDemo book={data.books[1]!} />
            <div>
              <p>
                A <a href={topics.components}>managed component</a> like <code>Reviews</code> has its own loader.
                Rendering it loads the data without navigating. Export <code>Pending</code> to show a placeholder just
                for the reviews.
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
