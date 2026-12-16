/** Keep canonical URLs and share images on the public site, even when rendering a preview. */
export const site = 'https://waypoint.reduxjs.org/'

export const siteName = 'Redux Waypoint'

const image = `${site}redux-waypoint.png`
const imageAlt = 'Redux Waypoint compass on a map. Full-stack React, powered by Redux.'

/** Both the Waypoint homepage and Starlight pages use the same preview artwork. */
export function socialMeta(title: string, description: string) {
  return [
    { property: 'og:image', content: image },
    { property: 'og:image:type', content: 'image/png' },
    { property: 'og:image:width', content: '1200' },
    { property: 'og:image:height', content: '630' },
    { property: 'og:image:alt', content: imageAlt },
    { name: 'twitter:title', content: title },
    { name: 'twitter:description', content: description },
    { name: 'twitter:image', content: image },
    { name: 'twitter:image:alt', content: imageAlt },
  ]
}
