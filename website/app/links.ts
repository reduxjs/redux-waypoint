const docs = import.meta.env.DEV ? 'http://localhost:4321/docs/' : '/docs/'
const concepts = docs + 'getting-started/core-concepts/'

export const repository = 'https://github.com/timdorr/redux-waypoint'

export const learn = {
  'Getting Started': docs + 'getting-started/introduction/',
  'Quick Start': docs + 'getting-started/quick-start/',
  'Core Concepts': concepts,
  Tutorial: docs + 'tutorial/',
}

export const documentation = {
  Guides: docs + 'guides/',
  'API Reference': docs + 'api/',
  Examples: docs + 'examples/',
}

export const footer = {
  Learn: learn,
  Documentation: documentation,
  Redux: {
    Redux: 'https://redux.js.org/',
    'Redux Toolkit': 'https://redux-toolkit.js.org/',
    'React Redux': 'https://react-redux.js.org/',
  },
  Community: {
    GitHub: repository,
    Discussions: repository + '/discussions',
    Discord: 'https://discord.gg/0ZcbPKXt5bZ6au5t',
    Contributing: repository + '/blob/main/CONTRIBUTING.md',
  },
}

export const topics = {
  loaders: concepts + '#loaders-and-selectors',
  actions: concepts + '#actions-and-forms',
  components: docs + 'guides/components/',
  rendering: docs + 'tutorial/progressive-rendering/',
  redux: docs + 'guides/redux/',
}

export const features = [
  {
    title: 'Nested routes and layouts',
    description: 'Keep a shared layout on screen as readers navigate between pages.',
    href: concepts + '#nested-routes-and-layouts',
  },
  {
    title: 'Forms and validation',
    description: 'Accept submissions before JavaScript loads and show field errors when validation fails.',
    href: docs + 'tutorial/forms-and-validation/',
  },
  {
    title: 'TypeScript inference',
    description: 'Infer component props and action arguments from your route module.',
    href: docs + 'guides/typescript/',
  },
  {
    title: 'Middleware',
    description: 'Check a user’s session and pass their account details to route loaders.',
    href: concepts + '#middleware-and-request-context',
  },
  {
    title: 'Error boundaries',
    description: 'Show a recovery message where a request failed and keep the rest of the page available.',
    href: concepts + '#pending-states-and-errors',
  },
  {
    title: 'Managed components',
    description: 'Give a reusable component its own loader so it can fetch data wherever you render it.',
    href: concepts + '#managed-components',
  },
  {
    title: 'React Server Components',
    description: 'Render parts of a page on the server and include interactive client components.',
    href: concepts + '#react-server-components',
  },
  {
    title: 'Flexible routing',
    description: 'Define routes in TypeScript or let Waypoint discover them from your files.',
    href: docs + 'guides/routing/',
  },
  {
    title: 'Deployment',
    description: 'Build with Vite and run your app with the standalone Waypoint server.',
    href: docs + 'guides/deployment/',
  },
  {
    title: 'Redux DevTools',
    description: 'Inspect the actions and state changes behind a navigation.',
    href: 'https://redux.js.org/tutorials/fundamentals/part-4-store#redux-devtools',
  },
]
