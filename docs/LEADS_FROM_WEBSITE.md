# Leads from ssavai.com

When someone sends a form on ssavai.com about Ssavai Apartments, Ssavai Sunshine or Odina, the website keeps its own
record, emails the enquiry as before, and also sends it here. It becomes a lead under Sales within seconds.

- **Address:** `POST /api/webhooks/leads/website`, signed: `X-Timestamp` (unix seconds) and `X-Signature` =
  hex HMAC-SHA256 of `<timestamp>.<body>` with the secret `WEBHOOK_SECRET`. The website holds the same value as `CRM_WEBHOOK_SECRET`.
- **Route:** the website's Worker calls this one directly inside Cloudflare (service binding `CRM`), not over the internet.
- **Project:** matched by project code: `SSAVAI-APT`, `SSAVAI-SUN`, `ODINA`. Do not change these codes. If a code is missing here,
  the lead still arrives, without a project.
- **Same number again:** no second lead. The first lead gets a note and its owner is told.
- **Who is told:** the salesperson the lead goes to; while there is no salesperson, every Owner.
- **Settings in Cloudflare (set 2026-12-30):** secret `WEBHOOK_SECRET` on the Worker `nirmaan-crm`; secret `CRM_WEBHOOK_SECRET` and
  service binding `CRM` on the Pages project `ssavai-website`, production only. To change the key, set the same new value in both
  places, then publish the website again. Leads sent in between are refused and the website tries them again.
- **If the CRM is down:** the website keeps the enquiry and tries again (docs/operations.md in the website's repository).
- **To switch off:** remove `CRM_WEBHOOK_SECRET` from the website's settings in Cloudflare. Emails and the website's own list go on.
- **After 24 months:** erased by itself at night, counted from the last contact, when the setting `privacy.erase_leads_months` is 24
  (src/routes/privacy.js). Leads with a booking, a flat on hold or token money stay. Old backup files in Google Drive are not changed.
- **Erasing a person:** erase in both places: here under Privacy, and on https://ssavai.com/leads.
- Calls and WhatsApp taps carry no name or number, so they cannot become leads.
