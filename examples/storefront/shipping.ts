import type { ActionIssue } from '@reduxjs/waypoint'

/** Only these fields may be saved or shown again after a validation error. */
export const shippingFields = [
  ['name', 'Name'],
  ['email', 'Email'],
  ['street', 'Street address'],
  ['city', 'City'],
  ['region', 'Region'],
  ['postal', 'Postal code'],
] as const

export type Shipping = Record<(typeof shippingFields)[number][0], string>

/** Build a new address from the expected text fields. A repeated field arrives as an array. */
export function validateShipping(input: Partial<Record<keyof Shipping, unknown>>) {
  const shipping: Shipping = { name: '', email: '', street: '', city: '', region: '', postal: '' }
  const issues: ActionIssue[] = []

  for (const [key, label] of shippingFields) {
    const value = input?.[key]
    if (typeof value !== 'string' || !value.trim()) {
      issues.push({ path: [key], message: label + ' is required.' })
    } else {
      shipping[key] = value.trim()
    }
  }

  if (shipping.email && !/^[^@\s]+@[^@\s]+$/.test(shipping.email)) {
    issues.push({ path: ['email'], message: 'Enter an email address with an @ sign.' })
  }

  return { shipping, issues }
}
