// Node ESM resolve hook used only by tests/client-harness.js.
// In the browser, /js/main.js imports "../shared/constants.js" which resolves
// to /shared/constants.js (served by the server from <project>/shared).
// On disk public/shared does not exist, so this hook redirects those imports
// to the real <project>/shared files, matching the production URL layout.

export async function resolve(specifier, context, nextResolve) {
  if (context.parentURL && context.parentURL.includes('/public/js/') && specifier.startsWith('../shared/')) {
    const target = new URL(specifier, context.parentURL);
    const redirected = target.href.replace('/public/shared/', '/shared/');
    if (redirected !== target.href) return nextResolve(redirected, context);
  }
  return nextResolve(specifier, context);
}
