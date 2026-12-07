export const htmlHeaders = { 'Content-Type': 'text/html; charset=utf-8' }

const statusMessages = {
  400: 'Bad Request',
  403: 'Forbidden',
  404: 'Not Found',
  413: 'Content Too Large',
  415: 'Unsupported Media Type',
  431: 'Request Header Fields Too Large',
  500: 'Internal Server Error',
}

type ErrorStatus = keyof typeof statusMessages

/** Return a short HTML error page. The request handler removes the body for HEAD. */
export function statusDocument(status: ErrorStatus): Response {
  const message = statusMessages[status]
  const body = `<!DOCTYPE html><html><head><meta charSet="utf-8"/></head><body><h1>${message}</h1></body></html>`

  return new Response(body, { status, headers: htmlHeaders })
}
