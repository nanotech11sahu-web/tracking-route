/** Fill these in to show "talk to us" links and "Choose plan" buttons. Empty values stay hidden. */
export const CONTACT = { phone: '', whatsapp: '', email: '' };

export const contactLinks = [
  CONTACT.whatsapp && { label: 'WhatsApp us', href: 'https://wa.me/' + CONTACT.whatsapp.replace(/\D/g, '') },
  CONTACT.phone && { label: 'Call ' + CONTACT.phone, href: 'tel:' + CONTACT.phone.replace(/\s/g, '') },
  CONTACT.email && { label: 'Email ' + CONTACT.email, href: 'mailto:' + CONTACT.email },
].filter(Boolean) as Array<{ label: string; href: string }>;
