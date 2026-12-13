import * as v from 'valibot'

export const filters = v.object({ size: v.optional(v.pipe(v.string(), v.toNumber()), '1') })
