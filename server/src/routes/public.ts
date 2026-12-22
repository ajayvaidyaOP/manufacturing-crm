// Unauthenticated endpoints: login page config and the website enquiry form.
import { Router } from 'express';
import { z } from 'zod';
import { all, getSetting, type DB } from '../db/index.js';
import type { Config } from '../config.js';
import { rateLimit } from '../lib/auth.js';
import * as C from '../lib/constants.js';
import * as f from '../lib/fields.js';
import { ROLES, type Role } from '../lib/permissions.js';
import { DEMO_PASSWORD } from '../db/seed.js';
import { createWebsiteLead } from './crm.js';

const enquirySchema = z.object({
  company_type: z.enum(C.WEBSITE_COMPANY_TYPES, 'Tell us who you are'),
  interests: z
    .array(z.enum([...C.SERVICE_INTERESTS, ...C.PRODUCT_CATEGORIES] as [string, ...string[]]))
    .min(1, 'Pick at least one product or service')
    .max(12),
  contact_name: f.reqText(150),
  company_name: f.text(200),
  email: z.email('Enter a valid email').max(200),
  phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Enter a valid phone number'),
  city: f.text(100),
  country: f.text(100),
  message: f.text(2000),
  /** Honeypot: hidden from people, filled by bots. */
  website_url: z.string().max(500).optional(),
});

export function publicRoutes(db: DB, config: Config) {
  const router = Router();
  const limiter = rateLimit(8, 10 * 60_000, (req) => `enquiry:${req.ip}`);

  router.get('/config', (_req, res) => {
    const company = getSetting(db, 'company', C.DEFAULT_COMPANY);
    res.json({
      company: { name: company.name, tagline: company.tagline, website: company.website },
      demoMode: config.demoMode,
      demoPassword: config.demoMode ? DEMO_PASSWORD : undefined,
      demoAccounts: config.demoMode
        ? all<{ email: string; name: string; role: Role }>(
            db,
            `SELECT email, name, role FROM users WHERE active = 1 AND email LIKE '%@cdi.demo' ORDER BY id`,
          ).map((u) => ({ ...u, roleName: ROLES[u.role] }))
        : [],
      enquiry: { companyTypes: C.WEBSITE_COMPANY_TYPES, services: C.SERVICE_INTERESTS, products: C.PRODUCT_CATEGORIES },
    });
  });

  router.post('/enquiry', limiter, (req, res) => {
    const { website_url, ...input } = enquirySchema.parse(req.body ?? {});
    if (website_url) {
      res.status(201).json({ ok: true, reference: 'received' }); // Pretend success to bots.
      return;
    }
    const lead = createWebsiteLead(db, input);
    res.status(201).json({ ok: true, reference: lead.lead_no });
  });

  return router;
}
