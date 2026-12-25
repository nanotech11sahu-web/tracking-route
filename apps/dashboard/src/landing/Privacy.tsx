import { useEffect } from 'react';
import { COMPANY } from './contact';
import { Logo, Wrap } from './kit';

// Served at /privacy. Google Play links here, so keep it true to what the app and server actually do.
const UPDATED = '25 December 2026';

const link = 'font-medium text-teal underline break-all';

function Section({ title, id, children }: { title: string; id?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="mt-10 scroll-mt-6">
      <h2 className="text-xl font-semibold">{title}</h2>
      <div className="mt-3 space-y-3 leading-relaxed text-ink-2 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5">{children}</div>
    </section>
  );
}

export function Privacy() {
  // The page renders after load, so the browser cannot jump to /privacy#delete-account by itself.
  useEffect(() => {
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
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
          <h1 className="text-3xl font-semibold">Privacy policy</h1>
          <p className="mt-2 text-sm text-ink-2">PMC SMART TRACK Android app and website. Last updated {UPDATED}.</p>
          <p className="mt-6 leading-relaxed">
            PMC SMART TRACK is made by {COMPANY.name}, Rourkela, Odisha, India. Companies use it to record the attendance,
            route and client visits of their own field employees during work. A company signs up on this website or is set up by
            us, and its admins create the accounts of its employees. If you are an employee, your employer creates your account
            and decides how the records are used.
          </p>

          <Section title="Sign-up and enquiry forms on this website">
            <ul>
              <li>Sign-up: your company name, your name, email, mobile number and password, used to create and run your company's account and to contact you about it.</li>
              <li>Enquiry form: your name and mobile number and, if you give them, your email, company name and message. We also store your IP address, the time and the consent wording you ticked.</li>
              <li>We use enquiry details to reply to you by phone, RCS, WhatsApp, email or SMS. To withdraw your consent or have the details deleted, email <a className={link} href={'mailto:' + COMPANY.email}>{COMPANY.email}</a>.</li>
            </ul>
          </Section>

          <Section title="Location">
            <p>
              The app collects location data to show live tracking, record your route and distance, and verify shop visits,
              <strong> even when the app is closed or not in use</strong>. This happens only between Punch In and Punch Out.
              A notification stays on screen the whole time. No location is collected while you are off duty.
            </p>
          </Section>

          <Section title="What else is collected">
            <ul>
              <li>Account details your employer enters, such as your name, employee code and mobile number.</li>
              <li>A selfie at punch in (and at punch out if your company asks for it). The face and blink check runs on your phone using Google ML Kit, which may send Google technical usage data. We do not use your face to identify you.</li>
              <li>Visit records you create: shop name, owner or contact name, mobile number, address, notes and photos.</li>
              <li>Phone details: an identifier for the phone, make, model, Android and app version, battery level, network type and IP address.</li>
              <li>Phone status used to stop false records: whether GPS is on, which permissions are allowed, whether the phone is rooted or an emulator, developer settings, and whether a known fake GPS app is installed.</li>
            </ul>
          </Section>

          <Section title="Why it is used">
            <p>Only to record attendance, routes, distance and visits, to make reports for your employer, to keep accounts secure and to detect faked records. We do not sell your data and we do not use it for advertising.</p>
          </Section>

          <Section title="Who can see it">
            <ul>
              <li>Your company's admins and managers, in the company dashboard.</li>
              <li>Service providers who run the system for us: GoDaddy (hosting and database), Cloudinary (photo storage), and Google Maps and OpenStreetMap (maps and addresses, which receive coordinates).</li>
              <li>Authorities, only when the law requires it.</li>
            </ul>
          </Section>

          <Section title="Security">
            <p>Data travels over encrypted HTTPS connections. Passwords are stored only as salted hashes. Each account is linked to one phone, and access to records is limited by company and role.</p>
          </Section>

          <Section title="How long it is kept">
            <p>Selfies and detailed location history are deleted after your company's retention period, which is 12 months unless the company changes it. Attendance summaries, visit records and visit photos are kept until your company asks for them to be deleted.</p>
          </Section>

          <Section id="delete-account" title="Delete your PMC SMART TRACK account and data">
            <p>An employee account belongs to the employer's company, so a deletion request is handled by the company admin or by us. If you signed your company up yourself, email us. To ask for your PMC SMART TRACK account and data to be deleted:</p>
            <ol className="list-decimal space-y-2 pl-5">
              <li>Ask your company's admin to remove your account from the PMC SMART TRACK dashboard, or email <a className={link} href={'mailto:' + COMPANY.email + '?subject=Delete%20my%20PMC%20SMART%20TRACK%20account'}>{COMPANY.email}</a> with the subject "Delete my PMC SMART TRACK account".</li>
              <li>In the email, give your name, your employee code or mobile number, and your company name, so we can find the right account.</li>
              <li>We confirm the request with your company's admin and reply to you by email once it is done.</li>
            </ol>
            <p><strong>What is deleted:</strong> your account and sign-in, your phone link, your selfies, your location history and route points, and the details of your phone.</p>
            <p><strong>What may be kept:</strong> attendance summaries and visit records that your employer needs for its own business records, kept only until your employer asks for them to be deleted, and records we must keep by law.</p>
            <p>You can also ask us to delete only some of your data, such as your selfies or location history, without closing the account. Use the same email address.</p>
          </Section>

          <Section title="Contact">
            <p>
              {COMPANY.name}<br />
              Phone: <a className={link} href={'tel:+91' + COMPANY.phone}>{COMPANY.phone}</a><br />
              Email: <a className={link} href={'mailto:' + COMPANY.email}>{COMPANY.email}</a><br />
              Website: <a className={link} href={'https://' + COMPANY.website}>{COMPANY.website}</a>
            </p>
          </Section>

          <Section title="Changes">
            <p>If this policy changes, the new version will appear on this page with a new date.</p>
          </Section>
        </article>
      </main>
    </>
  );
}
