const FAQ: Array<[string, string]> = [
  ["What is PMC SMART TRACK?", "PMC SMART TRACK is a smart employee tracking and workforce management solution designed to help businesses monitor field employees, manage attendance, track employee movements and maintain daily work records through a centralized platform."],
  ["What is the main purpose of PMC SMART TRACK?", "The main purpose is to simplify employee attendance, GPS tracking, field visit management, work monitoring and team performance management, helping businesses improve operational efficiency and accountability."],
  ["Who can use PMC SMART TRACK?", "Marketing and sales companies, field marketing agencies, FMCG, pharmaceutical, real estate, delivery and service businesses, security agencies, telecom and distribution companies, and any business with field employees or mobile teams."],
  ["Can I track my employees' live locations?", "PMC SMART TRACK is designed for GPS-based employee tracking. Authorized administrators can monitor employee location information according to the application's tracking settings and permissions."],
  ["Can I manage employee attendance through this app?", "Yes. Businesses can manage employee attendance digitally, helping administrators maintain employee reporting records and attendance information."],
  ["Does the app support GPS-based attendance?", "The application is designed to associate employee attendance activities with GPS location information, helping businesses maintain location-based attendance records."],
  ["Can I see where my employees visited during the day?", "The Client Visit Management feature allows employees to record the clients or business locations they visit. Administrators can use these records to review field activities."],
  ["Can I know when an employee visited a particular client?", "Yes. Client visit records can help administrators review the recorded visit date and check-in time."],
  ["Can I know how much time an employee spent at a particular shop or client location?", "The Client Visit Management workflow can record check-in and check-out information. Where both timestamps are available, visit duration can be calculated."],
  ["Can employees add new clients during field visits?", "Yes. Employees can register new clients by entering details such as business name, mobile number, business type and remarks."],
  ["Can employees upload client photographs?", "The client visit screen includes a photo-upload option, allowing employees to add photographs associated with a client record or visit."],
  ["Can I see the complete daily activities of my employees?", "Administrators can review recorded employee activities, attendance information and client visit records to understand daily field operations."],
  ["Can I assign employees to different teams?", "Employee management includes manager and team assignment fields, helping businesses organize employees according to their operational structure."],
  ["Can I set different working shifts for employees?", "Employee profiles include shift start and shift end settings, helping businesses configure employee working schedules."],
  ["Can I manage employees working in different cities?", "PMC SMART TRACK is intended for businesses managing field teams. City-wise employee organization can help administrators manage distributed teams, subject to the configured account structure."],
  ["Can I monitor my sales and marketing team?", "Yes. Recorded client visits and employee activity information can help sales and marketing managers review field operations and monitor team activities."],
  ["Can I check how many clients an employee visited in one day?", "Client visit records can be used to prepare employee-wise and date-wise visit summaries, depending on the available reporting features."],
  ["Is PMC SMART TRACK useful for small businesses?", "Absolutely. Small businesses can use employee tracking and attendance management to organize their field workforce and maintain better operational records."],
  ["Is PMC SMART TRACK suitable for large companies?", "PMC SMART TRACK is designed as a workforce management solution for businesses of different sizes. Employee capacity, team structure and account requirements should be confirmed according to the selected deployment plan."],
  ["Can I manage my employees remotely?", "Yes. A centralized management dashboard can help authorized administrators review employee and field activity information without being physically present at every work location."],
  ["Do employees need a separate login?", "Employees can access the application using their assigned Employee Code and password."],
  ["Is an internet connection required?", "An internet connection is generally needed for transmitting employee activity and location information to the management system. Offline operation and automatic synchronization depend on the application's supported functionality."],
  ["Is employee location tracking secure?", "Employee location information should be accessible only to authorized administrators and used for legitimate business purposes. Location permissions and employee awareness are important."],
  ["Can I use PMC SMART TRACK for my own company?", "Yes. Businesses can use PMC SMART TRACK to organize employee attendance, field activities and workforce monitoring according to their operational requirements."],
  ["Can I purchase PMC SMART TRACK for my business?", "Yes. Businesses interested in using PMC SMART TRACK can contact Perfect Media Communication to discuss their requirements, available plans and implementation."],
  ["Who developed PMC SMART TRACK?", "PMC SMART TRACK is developed by Perfect Media Communication (PMC), a Rourkela-based digital solutions and technology service provider."],
  ["Can PMC SMART TRACK be customized for my business?", "Businesses with specific employee tracking, attendance and field management requirements can contact the PMC team to discuss customization and implementation possibilities."],
  ["How can I get a demo of PMC SMART TRACK?", "You can contact the PMC team to request a product demonstration and understand how PMC SMART TRACK can support your business operations."],
  ["What makes PMC SMART TRACK useful for businesses?", "PMC SMART TRACK brings employee attendance, GPS-based field tracking and client visit management together to help businesses improve workforce visibility, maintain activity records and manage field operations more effectively."],
  ["How can I contact PMC SMART TRACK?", "For product information, demonstrations, business enquiries and subscriptions, contact Perfect Media Communication (PMC): 9437404000, pmcyellowpages@gmail.com, www.pmcyellowpages.com."],
];

/** A different set of questions on each visit. */
export function randomQuestions(count: number): Array<[string, string]> {
  const pool = [...FAQ];
  for (let i = pool.length - 1; i > 0; i--) {
    const k = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[k]] = [pool[k], pool[i]];
  }
  return pool.slice(0, count);
}
