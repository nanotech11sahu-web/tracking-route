import { useEffect, type ReactNode } from 'react';
import { COMPANY } from './contact';
import { useTiers } from './price';
import { Logo, Wrap } from './kit';

// Served at /terms. A plain draft of how the product works today; the owner should check it.
const UPDATED = '25 December 2026';

const link = 'font-medium text-teal underline break-all';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="text-xl font-semibold">{title}</h2>
      <div className="mt-3 space-y-3 leading-relaxed text-ink-2 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5">{children}</div>
    </section>
  );
}

export function Terms() {
  const tiers = useTiers();
  useEffect(() => {
    document.title = 'Terms & Condition | PMC SMART TRACK';
  }, []);
  return (
    <>
      <header className="bg-deep text-white">
        <Wrap className="flex min-h-18 items-center">
          <a href="/" className="flex min-h-11 items-center gap-2 text-lg font-semibold"><Logo />PMC SMART TRACK</a>
        </Wrap>
      </header>
      <main className="px-5 py-12">
        <article className="mx-auto max-w-[70ch]">
          <h1 className="text-3xl font-semibold">Terms &amp; Condition</h1>
          <p className="mt-2 text-sm text-ink-2">PMC SMART TRACK Android app and website. Last updated {UPDATED}.</p>
          <p className="mt-6 leading-relaxed">
            PMC SMART TRACK is provided by {COMPANY.name}, Rourkela, Odisha, India. By signing up or using it, your company
            agrees to these terms. The person who signs up confirms that they may agree on the company's behalf.
          </p>

          <Section title="The service">
            <p>A web dashboard and an Android app that record the attendance, location, route and client visits of your field employees between Punch In and Punch Out. Location and other readings depend on the employee's phone, its settings, GPS and the internet connection, so they can be inaccurate, delayed or missing.</p>
          </Section>

          <Section title="Free trial">
            <p>A new company account has a free trial of 3 days. When it ends, the dashboard and the mobile app stop working until you buy a plan.</p>
          </Section>

          <Section title="Price and payment">
            <ul>
              <li>The price per user per month depends on team size: {tiers.map((t) => `₹${t.pricePerUser} (${t.users})`).join(', ')}. GST is extra.</li>
              <li>Payment is arranged directly with PMC. The website does not take payments and nothing is charged automatically.</li>
              <li>A paid plan covers an agreed number of active employees for an agreed period. When it ends, the dashboard and app stop working until it is renewed.</li>
            </ul>
          </Section>

          <Section title="Your responsibilities">
            <ul>
              <li>Tell your employees that they are tracked, what is recorded and why, and get their consent before you track them.</li>
              <li>Use the records only for lawful business purposes, and follow the laws that apply to you, including those on employee privacy and personal data.</li>
              <li>Keep your company's passwords safe, give access only to people who need it, and remove it when they leave.</li>
              <li>Give correct sign-up details.</li>
              <li>Do not misuse the service, try to reach another company's data, or interfere with how it works.</li>
            </ul>
          </Section>

          <Section title="Suspension">
            <p>PMC may suspend a company account, for example if payment is not made or these terms are broken. While an account is suspended, the dashboard and the mobile app cannot be used.</p>
          </Section>

          <Section title="Your data">
            <p>How data is collected, used and kept is described in the <a className={link} href="/privacy">Privacy Policy</a>. To have your company's account and data deleted, email <a className={link} href={'mailto:' + COMPANY.email}>{COMPANY.email}</a>.</p>
          </Section>

          <Section title="Changes">
            <p>If these terms change, the new version will appear on this page with a new date.</p>
          </Section>

          <Section title="Contact">
            <p>
              {COMPANY.name}<br />
              Phone: <a className={link} href={'tel:+91' + COMPANY.phone}>{COMPANY.phone}</a><br />
              Email: <a className={link} href={'mailto:' + COMPANY.email}>{COMPANY.email}</a><br />
              Website: <a className={link} href={'https://' + COMPANY.website}>{COMPANY.website}</a>
            </p>
          </Section>
        </article>
      </main>
    </>
  );
}
