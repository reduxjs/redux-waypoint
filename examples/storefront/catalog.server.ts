/** All prices are in US cents. Inventory counts the units available to order. */
export type Product = {
  id: string
  name: string
  description: string
  category: 'Backpacks' | 'Tents' | 'Sleeping bags' | 'Hiking footwear' | 'Accessories'
  priceCents: number
  image: string
  inventory: number
}

const products: Product[] = [
  {
    id: 'switchback-22',
    name: 'Switchback 22L Daypack',
    description: 'A compact pack with a wide front pocket for a rain shell and a padded back for long day hikes.',
    category: 'Backpacks',
    priceCents: 7900,
    image: '/products/switchback-22.svg',
    inventory: 12,
  },
  {
    id: 'timberline-48',
    name: 'Timberline 48L Pack',
    description: 'An overnight pack with a floating lid and a broad hip belt to support a full weekend kit.',
    category: 'Backpacks',
    priceCents: 18900,
    image: '/products/timberline-48.svg',
    inventory: 3,
  },
  {
    id: 'eddy-30',
    name: 'Eddy 30L Rolltop',
    description: 'Coated fabric and a roll-top closure keep splashes off your gear on a wet portage.',
    category: 'Backpacks',
    priceCents: 11900,
    image: '/products/eddy-30.svg',
    inventory: 7,
  },
  {
    id: 'alder-2',
    name: 'Alder Two-Person Tent',
    description: 'A low dome with two crossing poles and a covered entrance to leave muddy boots outside.',
    category: 'Tents',
    priceCents: 23900,
    image: '/products/alder-2.svg',
    inventory: 5,
  },
  {
    id: 'ridgeline-1',
    name: 'Ridgeline Solo Tent',
    description: 'A solo shelter that pitches with two trekking poles and packs down to the size of a water bottle.',
    category: 'Tents',
    priceCents: 16500,
    image: '/products/ridgeline-1.svg',
    inventory: 0,
  },
  {
    id: 'meadow-4',
    name: 'Meadow Four-Person Tent',
    description: 'Steep walls leave room for four sleeping pads. A tall doorway makes it easy to carry gear inside.',
    category: 'Tents',
    priceCents: 34900,
    image: '/products/meadow-4.svg',
    inventory: 2,
  },
  {
    id: 'juniper',
    name: 'Juniper Mummy Bag',
    description: 'A contoured hood and tapered footbox hold warmth close on chilly nights in the high country.',
    category: 'Sleeping bags',
    priceCents: 15900,
    image: '/products/juniper.svg',
    inventory: 8,
  },
  {
    id: 'cottonwood',
    name: 'Cottonwood Camp Bag',
    description: 'A roomy rectangular bag with a soft checked lining and a side zipper that opens flat for two.',
    category: 'Sleeping bags',
    priceCents: 8950,
    image: '/products/cottonwood.svg',
    inventory: 16,
  },
  {
    id: 'sandbar',
    name: 'Sandbar Summer Bag',
    description: 'Light insulation takes the edge off a cool breeze. Unzip the footbox for extra airflow.',
    category: 'Sleeping bags',
    priceCents: 6900,
    image: '/products/sandbar.svg',
    inventory: 4,
  },
  {
    id: 'talus',
    name: 'Talus Hiking Boots',
    description: 'High leather uppers, padded ankle cuffs and deep rubber lugs for rough, rocky trails.',
    category: 'Hiking footwear',
    priceCents: 17900,
    image: '/products/talus.svg',
    inventory: 6,
  },
  {
    id: 'switchback-low',
    name: 'Switchback Trail Shoes',
    description: 'Low mesh uppers dry quickly after stream crossings. A rubber toe cap protects against loose stones.',
    category: 'Hiking footwear',
    priceCents: 11400,
    image: '/products/switchback-low.svg',
    inventory: 11,
  },
  {
    id: 'shoal',
    name: 'Shoal Trail Sandals',
    description: 'Adjustable webbing straps and a textured footbed for lakeside walks and afternoons around camp.',
    category: 'Hiking footwear',
    priceCents: 7500,
    image: '/products/shoal.svg',
    inventory: 0,
  },
  {
    id: 'firefly',
    name: 'Firefly Camp Lantern',
    description: 'A dimmable lantern with a folding handle for hanging from a tent loop or carrying back to camp.',
    category: 'Accessories',
    priceCents: 3950,
    image: '/products/firefly.svg',
    inventory: 19,
  },
  {
    id: 'alder-mug',
    name: 'Alder Enamel Mug',
    description: 'A rolled steel rim and a generous handle make this 12-ounce mug easy to hold with gloves on.',
    category: 'Accessories',
    priceCents: 1450,
    image: '/products/alder-mug.svg',
    inventory: 32,
  },
  {
    id: 'eddy-flask',
    name: 'Eddy Trail Flask',
    description: 'A half-liter insulated bottle with a loop cap that clips to the outside of a pack.',
    category: 'Accessories',
    priceCents: 2800,
    image: '/products/eddy-flask.svg',
    inventory: 1,
  },
]

// Reviews load separately so a product page can show the item before its reviews arrive.
const reviews = [
  { productId: 'switchback-22', author: 'Mina', rating: 5, text: 'Fits my lunch and a fleece with room to spare.' },
  { productId: 'switchback-22', author: 'Cal', rating: 4, text: 'The pocket fits a wet jacket. I miss a key clip.' },
  { productId: 'alder-2', author: 'Nora', rating: 4, text: 'Quick to pitch alone, a little snug with two wide pads.' },
  { productId: 'juniper', author: 'Dev', rating: 5, text: 'The hood stayed put even when I turned onto my side.' },
  { productId: 'talus', author: 'Sam', rating: 3, text: 'Took a few hikes to break in the stiff ankle cuffs.' },
  { productId: 'firefly', author: 'Bea', rating: 5, text: 'On low it lit up our card table for three evenings.' },
  { productId: 'alder-mug', author: 'Luis', rating: 4, text: 'A good size for coffee. The rim gets hot with tea.' },
]

/** Return fresh records so sorting or editing a result never changes another request's catalog. */
export async function listProducts() {
  return structuredClone(products)
}

export async function findProduct(id: string) {
  return structuredClone(products.find((product) => product.id === id))
}

export async function listReviews(productId: string) {
  return structuredClone(reviews.filter((review) => review.productId === productId))
}
