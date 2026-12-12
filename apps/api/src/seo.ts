/** Search and link-preview tags for the public landing page, added to the dashboard's HTML file when "/" is served. */
const SITE = 'https://tracking.indiapmc.com/';
const NAME = 'PMC SMART TRACK';
const TITLE = 'PMC SMART TRACK | GPS Employee Tracking and Attendance App';
const DESCRIPTION = 'PMC SMART TRACK: GPS employee tracking, attendance and client visit management for field teams. Plans from ₹99 per employee a month, less for bigger teams. Call 9437404000.';
const KEYWORDS = 'PMC SMART TRACK, PMC Smart Track, employee tracking app, GPS attendance app, field employee tracking software, sales team tracking, client visit management, attendance management India, Rourkela, Perfect Media Communication';

const DATA = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Organization',
      '@id': SITE + '#company',
      name: 'Perfect Media Communication (PMC)',
      url: 'https://www.pmcyellowpages.com',
      logo: SITE + 'logo-512.png',
      telephone: '+919437404000',
      address: { '@type': 'PostalAddress', addressLocality: 'Rourkela', addressRegion: 'Odisha', addressCountry: 'IN' },
    },
    { '@type': 'WebSite', url: SITE, name: NAME, publisher: { '@id': SITE + '#company' } },
    {
      '@type': 'SoftwareApplication',
      name: NAME,
      url: SITE,
      description: DESCRIPTION,
      applicationCategory: 'BusinessApplication',
      image: SITE + 'logo-512.png',
      operatingSystem: 'Android, Web',
      publisher: { '@id': SITE + '#company' },
      offers: [
        { '@type': 'Offer', name: 'Starter', price: '99', priceCurrency: 'INR' },
        { '@type': 'Offer', name: 'Standard', price: '149', priceCurrency: 'INR' },
        { '@type': 'Offer', name: 'Pro', price: '199', priceCurrency: 'INR' },
      ],
    },
  ],
};

export function privacyPage(html: string): string {
  const head = [
    `<title>Privacy Policy | ${NAME}</title>`,
    `<meta name="description" content="Privacy policy of the ${NAME} app: what is collected, including location, why, who sees it and how long it is kept.">`,
    `<link rel="canonical" href="${SITE}privacy">`,
  ].join('');
  return html.replace(/<title>[^<]*<\/title>/, () => head);
}

export function landingPage(html: string): string {
  const head = [
    `<title>${TITLE}</title>`,
    `<meta name="description" content="${DESCRIPTION}">`,
    `<meta name="keywords" content="${KEYWORDS}">`,
    '<meta name="robots" content="index, follow">',
    `<link rel="canonical" href="${SITE}">`,
    '<meta property="og:type" content="website">',
    `<meta property="og:site_name" content="${NAME}">`,
    `<meta property="og:title" content="${TITLE}">`,
    `<meta property="og:description" content="${DESCRIPTION}">`,
    `<meta property="og:url" content="${SITE}">`,
    '<meta property="og:locale" content="en_IN">',
    `<meta property="og:image" content="${SITE}logo-512.png">`,
    '<meta name="twitter:card" content="summary">',
    `<meta name="twitter:image" content="${SITE}logo-512.png">`,
    `<script type="application/ld+json">${JSON.stringify(DATA)}</script>`,
  ].join('');
  const noscript = `<noscript><h1>PMC SMART TRACK: track, manage, achieve</h1><p>${DESCRIPTION}</p><p>Perfect Media Communication (PMC), Rourkela. <a href="https://www.pmcyellowpages.com">www.pmcyellowpages.com</a>. <a href="/app/">Login</a></p></noscript>`;
  return html.replace(/<title>[^<]*<\/title>/, () => head).replace('<div id="root"></div>', () => '<div id="root"></div>' + noscript);
}
