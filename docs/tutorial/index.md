---
title: 'Tutorial: Storefront App'
sidebar:
  label: Overview
  order: 0
---

Build Waypoint Outfitters, a fictional outdoor equipment store. We'll start with one React
page and finish with a shop where you can find a tent, put it in a cart, sign in and place
a demo order. **Pay with WayPal** just completes the order in the app. No payment details
or outside service are involved.

Bring your React and TypeScript experience. You can start without knowing Redux.

[Download starter project](../../examples/storefront/README.md#download-starter-project)

## Follow the tutorial

Start with Chapter 1 for setup. To join later, make a [working copy](./getting-started.md#pick-up-from-a-checkpoint)
of the previous chapter's checkpoint. Each chapter ends with a way to compare your work.

- [1. Getting Started](./getting-started.md) · Run the homepage and make your first edit.
- [2. Routes and Navigation](./routes-and-navigation.md) · Share a header between the homepage and catalog.
- [3. Loading Data](./loading-data.md) · Display products, prices and availability.
- [4. Dynamic Routes](./dynamic-routes.md) · Give each product a URL and handle missing items.
- [5. Working with URLs](./working-with-urls.md) · Share a filtered catalog sorted by price.

## Change the store

- [6. Updating Data](./updating-data.md) · Change a cart and refresh the count in the header.
- [7. Handling Errors](./handling-errors.md) · Recover from invalid quantities and failed lookups.
- [8. Progressive Rendering](./progressive-rendering.md) · Show the product while its reviews load.
- [9. Reusable Components](./reusable-components.md) · Reuse catalog cards and load related gear independently.

## From sign-in to confirmation

- [10. Authentication and Sessions](./authentication-and-sessions.md) · Protect a demo account.
- [11. Forms and Validation](./forms-and-validation.md) · Correct a shipping form without losing the address.
- [12. Completing an Order](./completing-an-order.md) · Place an order and revisit a private receipt.

## Shared state and production

- [13. Adding Redux](./adding-redux.md) · Remember the last three products across pages.
- [14. Going to Production](./going-to-production.md) · Build and run the store with the standalone server.

## Explore the finished shop

After installing the packages in Chapter 1, run these commands from `waypoint-outfitters`.

```sh
node checkpoints/create.ts going-to-production tour
cd .work/tour
pnpm dev
```

Try a product with reviews, like the Switchback daypack. Add it to your cart and sign in as Robin.
Use fictional shipping details. The account, cart and orders live in memory for this demonstration.
