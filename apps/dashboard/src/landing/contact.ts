export const COMPANY = {
  name: 'Perfect Media Communication (PMC)',
  phone: '9437404000',
  email: 'pmcsmarttrack@gmail.com',
  tagline: 'TRACK. MANAGE. ACHIEVE.',
};

/** Rupees per user per month by team size, as first set up. The super admin's figures replace these once loaded. */
export const TIERS = [
  { name: 'Large Team', pricePerUser: 99, users: '11+ employees' },
  { name: 'Small Team', pricePerUser: 149, users: '4–10 employees' },
  { name: 'Starter', pricePerUser: 199, users: '1–3 employees' },
];

export const SOCIAL = {
  instagram: 'https://www.instagram.com/pmcsmarttrack/',
  facebook: 'https://www.facebook.com/profile.php?id=61597461067486',
  youtube: 'https://www.youtube.com/@PMCSMARTTRACK',
};

/** Set this once the app is listed on Google Play; the badge then links to it. */
export const PLAY_STORE_URL = '';

export const contactLinks = [
  { label: 'Call ' + COMPANY.phone, href: 'tel:+91' + COMPANY.phone },
  { label: 'Email ' + COMPANY.email, href: 'mailto:' + COMPANY.email },
];

/** "+91 98765 43210" or "098765 43210" as the 10 digits the server expects. */
export const mobile = (typed: string) => {
  const d = typed.replace(/\D/g, '');
  return d.length > 10 ? d.replace(/^(91|0)/, '') : d;
};
