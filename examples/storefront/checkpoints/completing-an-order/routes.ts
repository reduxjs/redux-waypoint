import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'

export const routes = defineRoutes([
  layout('./routes/layout.tsx', [
    index('./routes/home.tsx'), // /
    route('products', './routes/products.tsx'), // /products
    route('products/:productId', './routes/product.tsx'),
    route('cart', './routes/cart.tsx'),
    route('sign-in', './routes/sign-in.tsx'),
    layout('./routes/customer.tsx', [
      route('account', './routes/account.tsx'),
      route('checkout', './routes/checkout.tsx'),
      route('review', './routes/review.tsx'),
      route('orders/:orderId', './routes/order.tsx'),
    ]),
  ]),
])
