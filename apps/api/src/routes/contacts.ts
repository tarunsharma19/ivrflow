import { Router } from 'express';
import multer from 'multer';
import { parse } from 'csv-parse/sync';
import * as XLSX from 'xlsx';
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { createHash } from 'crypto';
import { prisma } from '../lib/prisma.js';
import { HttpError } from '../lib/error-handler.js';
import { logger } from '../lib/logger.js';

export const contactsRouter = Router();

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

type RawRow = Record<string, string | undefined>;

function normalizePhone(raw: string): string | null {
  const trimmed = String(raw).trim().replace(/\s+/g, '');
  const p = parsePhoneNumberFromString(trimmed, 'IN');
  return p?.isValid() ? p.number : null;
}

function extractRows(buffer: Buffer, mimetype: string): RawRow[] {
  const lc = mimetype.toLowerCase();
  if (lc.includes('csv') || lc.includes('text/plain')) {
    const text = buffer.toString('utf-8');
    return parse(text, { columns: true, skip_empty_lines: true, trim: true }) as RawRow[];
  }
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) return [];
  const sheet = wb.Sheets[sheetName];
  return XLSX.utils.sheet_to_json<RawRow>(sheet ?? {}, { defval: '' });
}

function pickPhone(row: RawRow): string | undefined {
  const phoneKeys = ['phone', 'mobile', 'number', 'Phone', 'Mobile', 'Number', 'PHONE', 'MOBILE', 'phone_number', 'PhoneNumber', 'Contact'];
  for (const k of phoneKeys) {
    if (row[k] && String(row[k]).trim()) return String(row[k]).trim();
  }
  const first = Object.values(row)[0];
  return first ? String(first).trim() : undefined;
}

function pickStr(row: RawRow, ...keys: string[]): string | undefined {
  for (const k of keys) {
    const v = row[k];
    if (v && String(v).trim()) return String(v).trim();
  }
  return undefined;
}

contactsRouter.post('/upload/:campaignId', upload.single('file'), async (req, res) => {
  const campaignId = req.params.campaignId;
  if (!campaignId) throw new HttpError(400, 'campaign_id_required');
  if (!req.file) throw new HttpError(400, 'missing_file');

  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    include: { client: { include: { suppression: true } } },
  });
  if (!campaign) throw new HttpError(404, 'campaign_not_found');

  const suppressedPhones = new Set(campaign.client.suppression.map((s) => s.phoneE164));

  let rows: RawRow[];
  try {
    rows = extractRows(req.file.buffer, req.file.mimetype);
  } catch {
    throw new HttpError(400, 'parse_error');
  }

  const contacts: Array<{
    campaignId: string;
    name?: string | null;
    phoneE164: string;
    tag?: string | null;
    city?: string | null;
    source?: string | null;
    dedupeHash: string;
  }> = [];

  let suppressed = 0;
  let invalid = 0;

  for (const row of rows) {
    const rawPhone = pickPhone(row);
    if (!rawPhone) { invalid++; continue; }

    const phoneE164 = normalizePhone(rawPhone);
    if (!phoneE164) { invalid++; continue; }

    if (suppressedPhones.has(phoneE164)) { suppressed++; continue; }

    const dedupeHash = createHash('sha256').update(campaignId + phoneE164).digest('hex');

    contacts.push({
      campaignId: campaignId ?? '',
      phoneE164,
      dedupeHash,
      name: pickStr(row, 'name', 'Name', 'NAME', 'full_name') ?? null,
      tag: pickStr(row, 'tag', 'Tag', 'TAG') ?? null,
      city: pickStr(row, 'city', 'City', 'CITY') ?? null,
      source: pickStr(row, 'source', 'Source', 'SOURCE') ?? null,
    });
  }

  const result = await prisma.contact.createMany({
    data: contacts,
    skipDuplicates: true,
  });

  logger.info({ campaignId, inserted: result.count, suppressed, invalid }, 'contacts uploaded');
  res.json({ inserted: result.count, suppressed, invalid, total: rows.length });
});

contactsRouter.get('/:campaignId', async (req, res) => {
  const { campaignId } = req.params;
  if (!campaignId) throw new HttpError(400, 'missing_campaign_id');
  const { page = '1', limit = '50', status } = req.query as Record<string, string>;
  const take = Math.min(parseInt(limit, 10) || 50, 200);
  const skip = (Math.max(parseInt(page, 10) || 1, 1) - 1) * take;

  const where: Record<string, unknown> = { campaignId };
  if (status) where.status = status;

  const [items, total] = await Promise.all([
    prisma.contact.findMany({ where, orderBy: { createdAt: 'desc' }, take, skip }),
    prisma.contact.count({ where }),
  ]);
  res.json({ items, total, page: Number(page), limit: take });
});
