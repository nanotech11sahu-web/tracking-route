import { Mail, Phone } from 'lucide-react';
import { COMPANY } from './contact';
import { EnquiryForm } from './Enquiry';
import { Wrap } from './kit';
import { SitePage } from './site';

const WAYS = [
  { icon: Phone, label: 'Call us', value: COMPANY.phone, href: 'tel:+91' + COMPANY.phone },
  { icon: Mail, label: 'Email us', value: COMPANY.email, href: 'mailto:' + COMPANY.email },
];

export function Contact() {
  return (
    <SitePage title="Contact Us" intro="Ask about a demonstration, pricing or your subscription for PMC SMART TRACK.">
      <Wrap className="grid items-start gap-5 lg:grid-cols-[0.6fr_1.4fr]">
        <div className="grid gap-3">
          {WAYS.map(({ icon: Icon, label, value, href }) => (
            <a key={href} href={href} className="flex items-center gap-4 rounded-xl bg-mist p-4 hover:underline">
              <span className="grid size-12 shrink-0 place-items-center rounded-full bg-sky text-white"><Icon className="size-6" /></span>
              <span className="min-w-0"><span className="block text-sm text-ink-2">{label}</span><span className="block font-bold break-all">{value}</span></span>
            </a>
          ))}
          <p className="rounded-xl bg-mist p-4 text-sm text-ink-2"><span className="block font-bold text-ink">{COMPANY.name}</span>Rourkela, Odisha, India</p>
        </div>
        <section aria-labelledby="enquiry-title" className="rounded-xl border border-edge p-5 shadow-sm md:p-6">
          <h2 id="enquiry-title" className="mb-4 text-xl font-bold">Send us an enquiry</h2>
          <EnquiryForm />
        </section>
      </Wrap>
    </SitePage>
  );
}
