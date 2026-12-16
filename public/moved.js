// The CRM moved from crm.mysociety.tech to crm.ssavai.com (Dec 2026). Pages are served without the Worker, so the
// Worker's own redirect cannot reach them; this sends anyone on the old address (old links, home-screen icons) to the
// same page on the new one. Loaded first in every page's <head>.
if (location.hostname === 'crm.mysociety.tech') location.replace('https://crm.ssavai.com' + location.pathname + location.search + location.hash);
