// One HTML file serves both: the public landing page at "/" and the dashboard under /app/.
// Each is loaded on its own, so neither downloads the other's code or styles.
const landing = ['/', '/index.html', ...(import.meta.env.DEV ? ['/app/welcome'] : [])].includes(location.pathname);
// Each import sits in its own function: written as one ternary, the build gives both pages the same stylesheet.
const pages = { landing: () => import('./landing/boot'), dashboard: () => import('./main') };
void pages[landing ? 'landing' : 'dashboard']();
