// One HTML file serves the public landing page at "/", the privacy policy at /privacy and the dashboard under /app/.
// Each is loaded on its own, so neither downloads the other's code or styles.
const landing = ['/', '/index.html', ...(import.meta.env.DEV ? ['/app/welcome'] : [])].includes(location.pathname);
const privacy = ['/privacy', ...(import.meta.env.DEV ? ['/app/privacy'] : [])].includes(location.pathname);
// Each import sits in its own function: written as one ternary, the build gives both pages the same stylesheet.
const pages = { landing: () => import('./landing/boot'), privacy: () => import('./landing/privacy-boot'), dashboard: () => import('./main') };
void pages[landing ? 'landing' : privacy ? 'privacy' : 'dashboard']();
