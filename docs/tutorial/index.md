---
title: 'Tutorial: Storefront App'
description: >-
  Build Waypoint Outfitters, a full-stack React store, in 14 chapters. Start with a product catalog
  and work through checkout and a production build.
sidebar:
  label: Overview
  order: 0
---

You're packing for a weekend camping trip. You've narrowed the choice down to two tents, and you'd
like to check the reviews on one before you buy it. Where was that tent again?

In this tutorial we'll build **Waypoint Outfitters**, the shop you're browsing. We'll start with a
single React component and work our way through a purchase, from finding the right tent to opening
the receipt in your account.

A store gives us some interesting questions to answer along the way. How do you make a search worth
bookmarking? When you add a tent to your cart, how does the header know to update its count? And
what should the page do if the server saved your change but the answer never reached your browser?

## How to follow along

If you're comfortable with React components, props, and basic TypeScript, you're ready. You won't
need any experience with Redux. We'll get as far as placing an order before we write our first Redux
code.

[Download starter project](../../examples/storefront/README.md#download-starter-project)

The download includes the artwork, styles, and a small catalog of camping gear. You'll write the
routes and components in your own copy of the app. Each chapter builds on the last, and you can
[start from a checkpoint](./getting-started.md#pick-up-from-a-checkpoint) whenever you need one.

## Browse the store

1. [Getting Started](./getting-started.md) gets the homepage running on your machine.
2. [Routes and Navigation](./routes-and-navigation.md) gives the catalog its own URL and both pages
   a shared header.
3. [Loading Data](./loading-data.md) brings the products from the server into a React component.
4. [Dynamic Routes](./dynamic-routes.md) uses one page to display any product in the catalog.
5. [Working with URLs](./working-with-urls.md) makes a filtered, sorted list of products shareable.

## Add gear to the cart

6. [Updating Data](./updating-data.md) connects the cart controls to server actions.
7. [Handling Errors](./handling-errors.md) explores what happens when the last flask is already in
   your cart.
8. [Progressive Rendering](./progressive-rendering.md) lets you shop while reviews load.
9. [Reusable Components](./reusable-components.md) adds recommendations using the cards you built
   for the catalog.

## Place an order

10. [Authentication and Sessions](./authentication-and-sessions.md) gives each shopper a private
    demo account.
11. [Forms and Validation](./forms-and-validation.md) lets shoppers correct a shipping form without
    starting over.
12. [Completing an Order](./completing-an-order.md) saves the order and gives the receipt a URL.

## Finish the app

13. [Adding Redux](./adding-redux.md) remembers products you've looked at as you move between pages.
14. [Going to Production](./going-to-production.md) builds the store and runs it on the standalone
    server.

## Explore the finished shop

Curious how it all fits together? After the
[initial setup](./getting-started.md#start-the-storefront), stop the development server and run
these commands from `waypoint-outfitters`.

```sh
node checkpoints/create.ts going-to-production tour
cd .work/tour
pnpm dev
```

Open the catalog, try a search, and add something to your cart. You can sign in as Robin and use a
fictional shipping address. **Pay with WayPal** simply places a demo order. There's no payment
service and no money changes hands.

When you're ready to build your own version, go back to [Chapter 1](./getting-started.md).
