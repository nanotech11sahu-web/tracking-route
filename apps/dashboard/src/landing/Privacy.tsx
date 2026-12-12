import { COMPANY } from './contact';
import { Logo, Wrap } from './kit';

// Served at /privacy. Google Play links here, so keep it true to what the app and server actually do.
const UPDATED = '12 December 2026';

const link = 'font-medium text-teal underline break-all';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="text-xl font-semibold">{title}</h2>
      <div className="mt-3 space-y-3 leading-relaxed text-ink-2 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5">{children}</div>
    </section>
  );
}

export function Privacy() {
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
            route and client visits of their own field employees during work. Your employer creates your account and decides
            how the records are used.
          </p>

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

          <Section title="How long it is kept and how to delete it">
            <p>Selfies and detailed location history are deleted after your company's retention period, which is 12 months unless the company changes it. Attendance summaries, visit records and visit photos are kept until your company asks for them to be deleted.</p>
            <p>You can ask to see, correct or delete your data, or to close your account. Ask your company's admin, or contact us using the details below.</p>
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
