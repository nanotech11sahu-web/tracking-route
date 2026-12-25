import { CalendarCheck, FileText, MapPin, Store } from 'lucide-react';
import { COMPANY } from './contact';
import { Wrap } from './kit';
import { page, SitePage } from './site';

// Only what the product does today and who makes it.
const DOES = [
  { icon: MapPin, color: 'bg-sky', title: 'Location and routes', text: 'See where your field team is and the route travelled between Punch In and Punch Out.' },
  { icon: CalendarCheck, color: 'bg-go', title: 'Attendance', text: 'Selfie-based attendance with location verification and working hours.' },
  { icon: Store, color: 'bg-[#f7941d]', title: 'Customer visits', text: 'Know which customers your team visited and what happened there.' },
  { icon: FileText, color: 'bg-[#1469b8]', title: 'Reports', text: 'Daily and employee-wise reports on travel, stops, visits and follow-ups.' },
];

const FOR = ['Pharma and medicine distributors', 'FMCG distributors', 'Manufacturing industries', 'Suppliers and wholesalers', 'Sales and marketing teams', 'Service and support teams'];

export function About() {
  return (
    <SitePage title="About Us" intro="PMC SMART TRACK helps businesses manage their field teams. Track. Manage. Achieve.">
      <Wrap className="grid gap-8">
        <section>
          <h2 className="text-2xl font-bold">Who we are</h2>
          <p className="mt-2 max-w-[75ch] leading-relaxed text-ink-2">PMC SMART TRACK is made by {COMPANY.name}, based in Rourkela, Odisha, India. It is a web dashboard and an Android app that show a company what its field employees do during work: attendance, location, routes and customer visits.</p>
        </section>
        <section>
          <h2 className="text-2xl font-bold">What it does</h2>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {DOES.map(({ icon: Icon, color, title, text }) => (
              <li key={title} className="rounded-xl border border-edge p-4 shadow-sm">
                <span className={`grid size-12 place-items-center rounded-full text-white ${color}`}><Icon className="size-6" /></span>
                <h3 className="mt-3 font-bold">{title}</h3>
                <p className="mt-1 text-sm text-ink-2">{text}</p>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h2 className="text-2xl font-bold">Who it is for</h2>
          <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {FOR.map((name) => <li key={name} className="rounded-lg bg-deep px-4 py-3 text-sm font-semibold text-white">{name}</li>)}
          </ul>
        </section>
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-mist p-5">
          <p className="font-bold">Try it with your team free for 3 days.</p>
          <div className="flex flex-wrap gap-3">
            <a href="/app/signup" className="inline-flex min-h-12 items-center rounded-full bg-sun px-5 font-semibold text-deep">Start free trial</a>
            <a href={page('contact')} className="inline-flex min-h-12 items-center rounded-full bg-deep px-5 font-semibold text-white">Contact us</a>
          </div>
        </section>
      </Wrap>
    </SitePage>
  );
}
