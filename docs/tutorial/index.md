---
title: 'Tutorial: Storefront App'
sidebar:
  order: 0
---

You'll build **Waypoint Outfitters**, an outdoor equipment store. The starter has a single homepage.
You'll add a catalog, load products on the server, and give each product its own URL.

Each chapter will build on the same app. You'll make filtered views shareable, keep the store usable
while reviews load, and let shoppers update their carts. At checkout, clicking **Pay with WayPal** will
complete the order and show a confirmation page. WayPal is just the name on the button. No payment
service or payment details are involved.

Later, you'll use Redux to share state across pages and build the store for production. You only need
basic React and TypeScript experience to start.

## Run the starter

Save the [starter files](../../examples/storefront/) together in a folder. Follow the
[setup instructions](../../examples/storefront/README.md) to make an editable copy and install the
packages with npm. Start the development server with `npm run dev` inside your copy.

Try changing the heading in [`routes/home.tsx`](../../examples/storefront/routes/home.tsx). The
[route configuration](../../examples/storefront/routes.ts) connects that component to `/`.

The chapters haven't been published yet. For now, you can return to the starting point by creating
another copy of the `starter` checkpoint.
