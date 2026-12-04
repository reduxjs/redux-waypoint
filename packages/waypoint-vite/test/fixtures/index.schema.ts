import * as v from 'valibot'

export const search = v.object({ size: v.optional(v.pipe(v.string(), v.toNumber()), '1') })
