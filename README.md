# NB MAGBANUA DENTAL CLINIC

A responsive dental appointment system built with HTML, CSS, JavaScript, Bootstrap 5, Node.js, and SQLite. This project runs locally; no hosted deployment has been created.

## Run

Requires Node.js 24 or later.

```powershell
npm install
npm start
```

Open **http://localhost:3000**. The first start creates `data/clinic.sqlite` with sample patients, six dental services, appointments, and a follow-up recommendation. Bootstrap is served locally, so the interface has no CDN dependency.

### Assigned local accounts

| Name / Username | Role | Password |
| --- | --- | --- |
| dwaynelei | Patient | `dwaynelei123` |
| policarpio | Patient | `policarpio123` |
| paredes | Patient | `paredes123` |
| alicando | Patient | `alicando123` |
| yongco | Clinic owner | `yongco123` |
| angeles | Admin | `angeles123` |
| amerna | Admin | `amerna123` |

Sign in using a username or email address. These simple passwords are for the current local demo database only. If you create a fresh database, it generates separate initial passwords in `data/account-credentials.json`. The assigned `.test` email addresses are placeholders and cannot receive email.

**Staff workspace** and **Patient portal** keep the username and password you already entered. With credentials entered, either button submits the sign-in form. When the username is empty, they suggest yongco or dwaynelei; a password is still required. Passwords are not embedded in the page or its JavaScript. Separately registered users continue signing in with their existing emails and passwords. Registration always creates a patient account.

The one-time `node scripts/update-demo-accounts.mjs` conversion backs up the database, renames the first four patient demos and the original admin while preserving their IDs, adds the two other administrators, and disables the two surplus old demo logins. Historical records are retained. Separately registered accounts are unchanged. Re-running the conversion does not reset passwords. Fresh databases start with the same seven assigned accounts and write a new credentials file.

Generated initial passwords do not expire automatically. **Forgot password?** sends a verification code to the registered email address. The assigned `.test` demo addresses cannot receive real email; use a real registered address for recovery. Signed-in Settings offers **Change password** (registered email and current password, then email OTP) and a separate **Forgot password?** link for email-only recovery.


### If an assigned account does not sign in

- Open **http://localhost:3000** after running `npm start`. Opening `public/index.html` directly or through a separate static/Live Server does not run the login API.
- Enter one exact username from the table and its password. Passwords are case-sensitive; do not copy the surrounding Markdown backticks or extra spaces.
- Select **Sign in**. The eye icon shows or hides the entered password. The workspace/portal shortcuts no longer overwrite an entered username or clear its password.
- Refresh the page with **Ctrl+F5** to load the updated login form. Restart `npm start` if an older server is running.
- The table lists this workspace's current assigned passwords. If a password was changed through recovery, use the replacement. A newly created database generates different passwords in `data/account-credentials.json`.

## Features and purpose

The patient portal combines **Dental services** and **Our dentists** into **Services & dentists**. Services appear first with explanations, current estimated durations, and prices; dentist profiles and **View availability** appear below. One **Book appointment** button in the page heading opens the booking form. Individual service and dentist cards do not have booking buttons. Owner and staff accounts use the same combined section. Only the owner sees the service price and duration editor; staff retain dentist availability controls.

The expanded general service explanations draw on [Cleveland Clinic dental cleaning](https://my.clevelandclinic.org/health/treatments/11187-dental-check-up), [Cleveland Clinic cavities](https://my.clevelandclinic.org/health/diseases/10946-cavities), and [NHS teeth whitening](https://www.nhs.uk/tests-and-treatments/teeth-whitening/). They do not promise specific procedures or outcomes for a consultation.

| Feature | Behavior |
| --- | --- |
| Registration and login | Registration emails a six-digit verification code and activates a patient account only after verification. Pending registrations cannot sign in. Codes expire in 10 minutes, work once, have a five-attempt limit, and can be resent after 60 seconds (up to three resends per challenge). SMTP is required. Passwords use salted scrypt hashes; HttpOnly server-side sessions expire after 24 hours. |
| Account management | A protected Clinic owner (yongco in this installation) is the only account that can grant or remove admin access. Account management and the account directory are owner-only. Staff retain clinic operations and patient records; account-list data is excluded from their API responses. Confirmations explain the change, all target sessions end, and the actor/time are recorded. Access-change timestamps use Philippine time, and phone record cards keep actions visible. Removal returns the account to Patient while preserving records. The owner cannot be demoted, disabled, or deleted. Registration always creates a patient account. |
| Overview | Admin Overview shows all-time totals, date-selected appointments, and the Needs review queue. Patient Overview prioritizes the next confirmed visit or booking request and any proposals requiring a response. Its calendar lists all bookings for the selected date; lifetime statistics are available in a collapsed section below. Patient pages display Approved bookings as Confirmed. |
| Patient directory | Patient identity is stored separately from staff permissions. Promoted patients retain directory, history, booking, and follow-up access. Counts distinguish appointment records from completed visits. History separates upcoming appointments from past/closed records, and export retains all appointment records. |
| Weekly schedule | The week runs Monday through Sunday, including the correct current week on Sundays. Events show time, patient/service, dentist, and actual status. Previous week, Today, and Next week remain visible on phones, which use a vertical agenda. |
| Profile and password | Patients and staff update their names and phone numbers, upload a profile picture, or change their password from Settings. Password resets require an email verification code, then end all sessions. |
| Password changes | Forgot password verifies an email OTP before allowing a new password, without requiring the old password. Settings requires the registered email and current password before sending an OTP; only OTP verification authorizes the new password. Recovery authorizations expire after five minutes, work once, and invalidate all account sessions when a password is changed. |
| Appointment booking | Choose Date, Dental service, Dentist, then Available times, then patient (staff only) and optional notes. The estimated reserved duration appears with the service. Start times are offered every 30 minutes and show the complete start-to-end range. Changing the date, service, dentist, or staff-selected patient clears the selected time and refreshes availability. Patients review the details and choose Confirm appointment before submitting; Cancel returns to the form with all selections and notes preserved. Follow-up bookings use the same confirmation. Staff also select the patient. Choose one of four dentist profiles. Each dentist has a separate appointment capacity per slot. Booking explains Sunday closure, paused dentists, and dates with no available times; submission is disabled until times can be selected. |
| Availability | Monday–Saturday, 9 AM–5 PM, with lunch from noon–1 PM. Bookings are limited to future slots within 90 days. The full reserved interval must fit before lunch or closing. SQLite overlap triggers prevent Pending or Approved appointments from overlapping for the dentist or patient, including concurrent bookings with different start times. |
| Status management | Staff approve pending requests, reject them with a distinct Rejected status, cancel bookings, and complete approved visits whose start time has passed. Closed records remain in history. Existing Cancelled records are preserved because their original rejection/cancellation intent cannot be reliably reconstructed. |
| Cancellation and rescheduling | Patients confirm before sending a cancellation request; choosing Keep appointment sends nothing. The original appointment remains until the clinic accepts, and feedback explicitly says it is awaiting clinic approval. Existing patient requests hide duplicate change actions while under review. Reschedule requests and clinic proposals retain the original time until acceptance. Patients can accept or decline clinic-proposed times from Overview, Follow up appointments, or appointment details; availability is rechecked. |
| Notifications | Booking acknowledgements, status updates, request decisions, and follow-up recommendations are saved as in-app notifications. Patients can mark them read. A red badge shows the exact unread total, including notifications beyond the 50 most recent displayed entries. Views refresh when focused and every 30 seconds while idle. **Email, SMS, and push delivery are not implemented.** |
| Appointment history | My appointments contains upcoming Pending/Approved bookings and change requests, ordered by newest request first. Appointment history contains past appointments and closed requests, including future bookings that were cancelled or rejected. The views are disjoint and preserve every record. Service history separately lists completed services. Staff patient-history dialogs retain upcoming and past/closed groups. |
| Service history | The patient completed-service log includes dates, times, dentists, and View visit details actions. Search/filter/pagination are available. Phone layouts use readable record cards with visible actions and no horizontal scrolling. |
| Follow up appointments | Active recommendations are separated from completed, cancelled, rejected, and withdrawn history. Staff choose an available time and confirm before sending. Unbooked recommendations can be edited or withdrawn with confirmation; patients are notified and cannot book withdrawn recommendations. Booked recommendations are managed through their appointment. Paused dentists are clearly identified, scheduling is disabled, and staff can edit the recommendation to choose another dentist. Times are recommendations and are rechecked on booking. The patient page groups Recommendations to book, Upcoming follow-ups, and Follow-up history, alongside any proposed times needing a response. Past recommendations and unconfirmed requests are explicitly identified. |
| Dentists | Owner and admins use **Manage availability** on each dentist profile to open a monthly calendar, select a date, and mark the whole day unavailable or reopen it. Patients use **View availability** to see available dates, blocked dates, Sundays, paused bookings, and dates with no times left. General availability shows Available; choosing a service shows the number of fitting start times, which are alternative starts rather than independent appointment capacity. **Choose a time** opens booking for the selected dentist and date. Date blocks persist and are checked for bookings, follow-ups, and reschedule requests/proposals and acceptance. The booking dentist dropdown disables dentists blocked on the selected date and labels them Unavailable on this date. Changing to a blocked date clears a flexible dentist selection and its time; assigned follow-up and reschedule dentists remain fixed with booking disabled until an available date is chosen. Existing appointments stay booked; staff see their count and must manage any affected visits separately. The existing global pause control still applies to all dates. |
| Staff dashboard | Counts by status, date calendar, current-day appointments, upcoming confirmed appointments, patient requests, and status distribution. |
| Patient history export | In the admin Patients directory, open View history, select Export log, and choose Open print preview. Review a table with patient contact details, appointment IDs, dates, full time ranges/durations, services, dentists, statuses, estimated fees, notes, and pending requests. Print / Save as PDF opens the browser print dialog. A4 landscape formatting repeats table headers on each printed page. Back to history or Close returns without printing; the old plain-text download is replaced. **Export all patient records** in the Patients page heading prepares one report grouped by every patient account, including inactive and promoted patients and accounts without visits. It uses a fresh staff-only export endpoint and ignores directory search filters. Each patient starts on a new printed page. |
| Search and scheduling | Appointment search, service and status filters, pagination, and weekly schedule navigation. Patient directory search supports name, email, and phone. |
| Responsive interface | Sidebar navigation becomes a drawer on phones; tables scroll within their cards. Dialogs support keyboard focus trapping and Escape to close. |

## Registration and password recovery

Registration requires a full name, email, and a clinic password of 10-128 characters. Submit the form to receive a six-digit email code. The account is created only after the code is verified; role requests in registration cannot grant staff access.

**Forgot password?** asks for the registered email, sends a verification code, and allows a new password after verification. It never asks for the forgotten password. Unknown and inactive accounts receive the same acknowledgement, but no usable recovery authorization. Settings has a separate **Forgot password?** link to this recovery flow. The main **Change password** form first verifies the registered email and current password, then sends an email OTP. Signed-in change challenges and authorizations are tied to the same account and session.

Codes expire after 10 minutes and work once. Each challenge allows five incorrect attempts, a 60-second resend cooldown, and at most three resends. A resent code replaces the previous one. Requests are limited per email and IP in SQLite. Verification is bound to an HttpOnly cookie, and refreshing the verification page resumes the same challenge. A verified reset grants five minutes to choose a new password. Successful resets end all sessions and invalidate pending recovery codes.

Pending registration stores only a salted password hash. OTPs are stored as hashes keyed by a random browser secret, never returned by the API or logged. Failed delivery never activates an account. Existing accounts remain usable without re-registering.

Configure the clinic sender privately in `.env`, then run `npm run email:check`. For Gmail use `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_SECURE=1`, `SMTP_USER` set to the sender address, and `SMTP_PASS` set to its Google app password. `SMTP_FROM` may specify the clinic sender name and address. Do not enter the normal Google password. For localhost HTTP use `COOKIE_SECURE=0`; use HTTPS and `COOKIE_SECURE=1` when deployed. The `.test` demo addresses cannot receive real messages.

If SMTP is missing or delivery fails, the app shows an error and does not activate registration or authorize recovery. It never falls back to exposing codes. Tests use a local SMTP mailbox instead of real recipients. Appointment notifications remain in-app; this change enables email only for account verification and password recovery.

## Project structure

```text
public/
  index.html                 Application shell
  favicon.svg                Clinic mark
  css/styles.css             Responsive design and component styles
  js/app.js                  Patient/staff views and API interactions
  vendor/bootstrap/          Locally served Bootstrap CSS
server/
  server.js                  HTTP server, API routes, authorization, availability
  database.js                SQLite schema and realistic seed records
  auth.js                    Password hashing and random token helpers
  mailer.js                  SMTP verification-code and recovery email
  demo-accounts.js           Assigned roster and history-preserving conversion
scripts/
  start.mjs                  Optional local .env loader and server startup
  update-demo-accounts.mjs    One-time replacement with a database backup
tests/
  system.test.js             Account, booking, ownership, and follow-up API tests
  storage.test.js            Persistence across process restarts
  browser.mjs                Desktop/tablet/mobile browser workflows
data/                        Generated database; excluded from Git
test-results/                Generated browser screenshots; excluded from Git
```

## Entity relationship diagram

![Dental clinic ERD with blue table headers and crow's-foot relationships](docs/erd.png)

Open the [PNG diagram](docs/erd.png) for sharing or the [scalable SVG diagram](docs/erd.svg) for printing and zooming. Read the three sections in order: **Clinic workflow**, **Account access & audit**, then **Independent system tables**. The account section repeats a small `users` reference to keep connectors local; it is the same table, not another entity. Regenerate both with `node scripts/generate-erd.mjs`.

The diagram below summarizes the clinic workflow. The [complete Mermaid ERD](docs/erd.mmd) includes all 15 tables and their columns, keys, and schema-level cardinalities, based on `server/database.js` and `server/account-access.js`.

```mermaid
erDiagram
    users |o--o{ appointments : patient_id
    services |o--o{ appointments : service_id
    dentists ||..o{ appointments : dentist_id
    users |o--o{ followups : patient_id
    services |o--o{ followups : service_id
    dentists ||..o{ followups : dentist_id
    appointments |o--o{ followups : appointment_id
    appointments ||--o{ reschedules : appointment_id
    users |o--o{ notifications : user_id
    appointments |o--o{ notifications : appointment_id
```

- Patients, administrators, and the clinic owner share `users`; `role`, `is_owner`, and `is_patient` describe their access and patient identity.
- Solid lines represent declared SQLite foreign keys. Dotted dentist links are maintained by application logic; `dentist_id` has no declared SQLite foreign-key constraint.
- A circle beside a parent means its reference is nullable in SQLite, even where the application requires a selection. A crow's foot means many child records are allowed.
- A follow-up recommendation can reference an appointment after booking. The database does not make `followups.appointment_id` unique, so the physical ERD permits multiple recommendations to reference an appointment.
- Pending and Approved appointments have unique `(date, time, dentist_id)` and `(date, time, patient_id)` combinations, preventing simultaneous active bookings for the same dentist or patient.
- The full diagram also includes sessions, legacy reset tokens, password authorizations, role-change auditing, credential-attempt counters, and migration tracking. `credential_attempts` and `app_migrations` have no foreign-key relationships.

## Development stages and validation

1. **Accounts and profiles:** registration, password hashing, sessions, ownership, profile edits, expiring reset links, and session revocation.
2. **Booking and status workflows:** slot availability, concurrent booking conflicts, approval, cancellation/reschedule requests, notifications, and patient history.
3. **Staff and patient interfaces:** responsive dashboards, filters, directory, schedule, recommendations, and browser workflow checks.

Run the API and file persistence checks:

```powershell
npm test
```

Run browser checks:

```powershell
npx playwright install chromium
npm run test:browser
npm run test:admin-browser
npm run test:patient-browser
npm run test:dentist-calendar
npm run test:service-duration
npm run test:patient-print
npm run test:email-otp
```

Browser checks use isolated, in-memory databases on ports 3001, 3002, and 3004. The admin workflow suite covers promoted patient identity, follow-up edits/withdrawal, proposal responses, rejection, dentist availability, Sunday week boundaries, and all seven admin sections at 1440, 768, 390, and 320 pixels. They cover staff and patient navigation, booking, approval, reschedule requests and acceptance, dentist profile selection, admin-proposed times and patient acceptance, separate booking/change-request filters, red unread count, green/yellow/red calendar dots, notification read state, profile editing, and document overflow at 1440, 768, and 390 pixels. The patient workflow suite covers selected calendar dates, upcoming/history separation, cancellation confirmation and clinic approval, grouped follow-ups, Sunday booking, unavailable dentists, dialog accessibility, and all seven patient pages at 1440, 768, 390, and 320 pixels. Screenshots are saved in `test-results/`. On Windows the test can reuse a cached Chromium installation; `BROWSER_PATH` can specify another Chromium executable.

API tests also use isolated data. They verify concurrent same-slot conflicts, cross-patient access denial, denial of patient staff operations, single-use follow-up booking, future-completion rejection, password-reset token reuse rejection, and logout/session invalidation. The persistence test upgrades a legacy disk database and restarts the server, checking retained account changes, sessions, appointment records, and simultaneous bookings for different dentists.

## Configuration and limits

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | Local HTTP port |
| `DB_PATH` | `data/clinic.sqlite` | SQLite database location |
| `LOCAL_RESET_LINKS` | unused | Legacy setting; OTP codes are never returned by the API |
| `COOKIE_SECURE` | off | Set to `1` to require HTTPS session cookies |

The server binds to `127.0.0.1`. Dates and clinic hours use the server’s local timezone; use Asia/Manila for this clinic when deploying elsewhere. The application assumes one clinic with four dentists and separate appointment capacity per dentist, and new bookings reserve the configured service duration: cleaning 60 minutes, consultation 30, filling 60, whitening 90, orthodontic consultation 30, and extraction consultation 30. Only the owner can use **Services & dentists / Edit service prices & durations** to type estimated prices in PHP (0?1,000,000, up to two decimals) and durations in whole minutes (1?240). Start times remain every 30 minutes. Existing bookings retain their saved duration through reschedules; pre-upgrade bookings retain their original 30 minutes. The one-time duration migration does not overwrite later staff edits. The extraction service is a consultation, not a promise of a 30-minute extraction procedure.

This is a tested local implementation, not a production security certification. Before real patient use, remove demo entry points and seed accounts, configure HTTPS and secure cookies, review healthcare privacy requirements and retention, add operational logging/monitoring and backups, and review abuse controls. Login throttling currently resets when the server restarts. No clinical treatment records or attachments are collected.

Back up the database before changing or removing sample data. No paid messaging or external services are required for local testing.

## Clinic update

The interface uses classic navy and blue accents, warm off-white surfaces, darker box borders, and muted green, gold, and red status colors. The administrator?s calendar shows green dots for Approved, yellow for Pending, red for Cancelled, and a muted violet for Completed. Mixed-status dates show multiple dots and have accessible status descriptions.

Existing records migrate automatically when starting the updated server. Existing unbooked follow-up recommendations default to the first sample dentist; booked follow-ups retain their appointment?s dentist. Existing appointments are assigned to the first sample dentist; original patient IDs, services, dates, and statuses are retained. Demo account emails and passwords remain unchanged for compatibility. Dentist names and profile details are placeholders for the clinic?s real team.

The admin sidebar omits Dental services. Staff can still choose a dental service when booking appointments or recommending follow-ups.

## Add a staff account

1. Have the person register an account using their own email and password.
2. Sign in as the **Clinic owner** and open **Account management** in the sidebar.
3. Search for the person's name or email, choose **Make staff**, and confirm **Grant staff access**.
4. The person signs in again to access the staff workspace.

The account list shows the current role and latest admin access change, including who made it and when. The owner can also choose **Remove staff access**, review the confirmation, and confirm removal. The account becomes a patient account, keeps its appointment history, and must sign in again on every device. Other admins cannot grant or remove access, including through direct API calls.

The protected owner is identified by a separate database flag and retains the admin role for clinic operations. Existing installations assign ownership to the active administrator named `yongco`; older installations without that administrator use the first active administrator. Ownership persists through restarts. A unique index permits only one owner, and database triggers block demotion, deactivation, or deletion of that account. Owner access is not transferable through Account management. Keep the owner credentials private; loss of those credentials requires clinic-controlled recovery outside this interface. Role changes, owner protection, session revocation, record preservation, and migration/restart behavior are tested.

The upper-right account arrow opens a dropdown in both portals. **Settings** opens **Account information** to view the account email and update the name or phone number. **Log out** ends the current session. The dropdown supports outside-click dismissal, Escape, and arrow-key navigation, and remains within the viewport on mobile screens.

Profile picture tests cover both roles, invalid and oversized files, account isolation, removal, browser reloads, and persistence after server restart. The picture endpoint requires an authenticated session and returns only the signed-in account's picture.

Non-owner administrator accounts are displayed as **Staff account** in the interface. The protected owner remains **Clinic owner**. Internal `admin` role values are retained; Account management and its account directory require the owner flag.

### Owner service and dentist management

In **Services & dentists**, only the clinic owner can add services or dentists, edit their names and descriptions/profiles, and archive or restore them. Service prices and estimated durations remain owner-only. Staff can view the catalogue and manage dentist availability and appointments.

Archive hides an entry from new booking lists while retaining its database record and appointment history. Upcoming pending/approved appointments and future open, unbooked follow-up recommendations must be reassigned or closed before archiving. Archived entries appear in an owner-only section with a Restore action. Permanent deletion is not provided.

### Hours and braces appointments

Both owner service editors accept Minutes or Hours, including decimal hours such as 1.5 hours (90 minutes). Values are saved as whole minutes, up to four uninterrupted hours. Arrange longer procedures directly with the clinic. Booking shows available starts that fit the full visit before lunch (12–1 PM) or closing (5 PM); start times remain every 30 minutes.

A one-time migration adds separate braces consultation (30 minutes, PHP 700), installation (2 hours, PHP 10,000 estimated initial payment), and adjustment (30 minutes, PHP 1,500) services. These are editable, provisional samples, not confirmed clinic fees. Installation pricing is an initial payment estimate, not a full treatment package. Descriptions explain these qualifications. Existing custom services are preserved; exact matching names are not duplicated. Pricing reference: https://www.drjamesdentalclinic.com/service-price. Appointment lengths are sample scheduling allocations for clinic review.

Patient My appointments includes a Rejected tab after Confirmed. Rejections require staff to enter a reason (1?1,000 characters), saved on the appointment and included in the patient notification, details, table, and printed report. Older rejected requests without a reason display a clear fallback.

The owner Overview includes four current-month metrics: all appointments, pending requests, completed appointments, and cancellation rate (cancelled / all scheduled appointments). Reporting uses scheduled appointment dates and current statuses. Monthly trend and service rankings cover the current month plus the previous five months, including zero-count months; the status breakdown covers the current month. Future months are excluded. Zero appointments yield a 0% rate. Staff and patient overviews are unchanged. Run `npm run test:owner-overview` for calculation, role, empty-state, and responsive browser checks.

Only the clinic owner sees **Export overview report** beside the Overview reporting month. It opens an aggregate print preview with the clinic logo, generation time in Philippine time, reporting periods, all four summary metrics, all three charts, and monthly supporting counts. **Print / Save as PDF** uses landscape pages. Rankings are expanded rather than clipped by dashboard scrolling. Patient names, contact details, appointment notes, and patient logs are excluded. Closing the preview removes the temporary print content.
