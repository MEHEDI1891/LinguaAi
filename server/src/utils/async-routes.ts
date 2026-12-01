/**
 * Express 4 does not forward rejected async route-handler promises to error
 * middleware. Wrap async handlers after route registration so failures reach
 * the central error handler instead of becoming unhandled rejections.
 */
export function wrapAsyncRoutes(router: unknown): void {
  const stack = (router as { stack?: Array<{ route?: { stack?: Array<{ handle: (...args: any[]) => unknown }> } }> }).stack ?? []
  for (const layer of stack) {
    for (const routeLayer of layer.route?.stack ?? []) {
      const original = routeLayer.handle
      if (original.constructor?.name !== 'AsyncFunction') continue
      routeLayer.handle = (request: any, response: any, next: any) => {
        Promise.resolve(original(request, response, next)).catch(next)
      }
    }
  }
}
