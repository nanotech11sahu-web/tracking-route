// One HTML file serves the public landing page at "/", the privacy policy at /privacy and the dashboard under /app/.
// /terms works like /privacy, and /app/platform is the PMC super admin panel.
// Each is loaded on its own, so neither downloads the other's code or styles.
const landing = ['/', '/index.html', ...(import.meta.env.DEV ? ['/app/welcome'] : [])].includes(location.pathname);
const privacy = ['/privacy', ...(import.meta.env.DEV ? ['/app/privacy'] : [])].includes(location.pathname);
const terms = ['/terms', ...(import.meta.env.DEV ? ['/app/terms'] : [])].includes(location.pathname);
const about = ['/about', ...(import.meta.env.DEV ? ['/app/about'] : [])].includes(location.pathname);
const contact = ['/contact', ...(import.meta.env.DEV ? ['/app/contact'] : [])].includes(location.pathname);
const platform = /^\/app\/platform(\/|$)/.test(location.pathname);
// Each import sits in its own function: written as one ternary, the build gives both pages the same stylesheet.
const pages = { landing: () => import('./landing/boot'), privacy: () => import('./landing/privacy-boot'), terms: () => import('./landing/terms-boot'), platform: () => import('./platform/boot'), about: () => import('./landing/about-boot'), contact: () => import('./landing/contact-boot'), dashboard: () => import('./main') };
void pages[landing ? 'landing' : privacy ? 'privacy' : terms ? 'terms' : about ? 'about' : contact ? 'contact' : platform ? 'platform' : 'dashboard']();
