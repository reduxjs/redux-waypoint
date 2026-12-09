import { defineRoutes, layout, route } from '@reduxjs/waypoint'

/** A reader's books, a page of managed book cards, and a book whose lookup throws on the server. */
export const routes = defineRoutes([
  layout('./routes/layout.tsx', [
    route('books/:id', './routes/book.tsx'),
    route('cards', './routes/cards.tsx'),
    route('broken', './routes/broken.tsx'),
  ]),
])
