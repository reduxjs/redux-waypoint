import { Link } from '@reduxjs/waypoint'

import { documentation, footer, learn, repository } from '../links'
import ThemeSwitcher from './ThemeSwitcher'

function Wordmark() {
  return (
    <Link className="wordmark" to="/">
      <img src="/redux-waypoint-compass.svg" width="72" height="72" alt="" />
      Redux Waypoint
    </Link>
  )
}

export function Header({ theme }: { theme: string }) {
  return (
    <header>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <div className="wrap masthead">
        <Wordmark />
        <nav aria-label="Main">
          <a href={learn['Getting Started']}>Docs</a>
          <a href={learn.Tutorial}>Tutorial</a>
          <a href={documentation['API Reference']}>API</a>
          <Link to="/blog">Blog</Link>
          <a href={repository}>
            GitHub <span aria-hidden="true">↗</span>
          </a>
        </nav>
        <ThemeSwitcher theme={theme} />
      </div>
    </header>
  )
}

export function Footer() {
  return (
    <footer>
      <div className="wrap colophon">
        <Wordmark />
        {Object.entries(footer).map(([heading, links]) => (
          <nav key={heading} aria-label={heading}>
            <h3>{heading}</h3>
            {Object.entries(links).map(([label, href]) => (
              <a key={label} href={href}>
                {label}
              </a>
            ))}
          </nav>
        ))}
        <small>
          © 2026 Tim Dorr and the Redux Waypoint contributors
          <a href={repository + '/blob/main/LICENSE'}>MIT License</a>
        </small>
      </div>
    </footer>
  )
}
