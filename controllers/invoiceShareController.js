// backend/controllers/invoiceShareController.js
// Share an invoice on WhatsApp with SHORT application links.
//
// 1. GET /api/invoices/:id/share-links              (login required)
//      -> { view_sig, short_id, pdf_url, attachments }
// 2. GET /api/invoices/public/:id/:sig              (PUBLIC) invoice data for the customer page
// 3. GET /api/invoices/share/:id/:fileId/:sig       (PUBLIC) opens the PDF / an attachment
//      fileId = "pdf" or an attachment id,  add ?download=1 to force download
// 4. GET /p/:code                                   (PUBLIC) short PDF link, e.g. /p/aB3xK9qZ
//
// The files are streamed through this server (no redirect), so the browser
// address bar always keeps the short link and never shows the Supabase URL.
//
// DB:   ALTER TABLE invoices ADD COLUMN short_code VARCHAR(12) UNIQUE;
//
// .env:
//   PUBLIC_API_URL=https://your-backend.com      (no trailing slash, no /api)
//   SHARE_SECRET=any-long-random-string          (falls back to JWT_SECRET)

const crypto = require('crypto');

const Invoice = require('../models/Invoice');
const InvoiceAttachment = require('../models/InvoiceAttachment');
const supabase = require('../config/supabase');

// Tenant model is optional (used only to show the company name / logo on the page)
let Tenant = null;
try {
  Tenant = require('../models/Tenant');
} catch (error) {
  Tenant = null;
}

// --------------------------------------------------
// HELPERS
// --------------------------------------------------

const getBucket = () => process.env.SUPABASE_BUCKET_NAME || 'invoice-saas';

const getSecret = () =>
  process.env.SHARE_SECRET || process.env.JWT_SECRET || 'change-this-share-secret';

const sign = (invoiceId, fileId) =>
  crypto
    .createHmac('sha256', getSecret())
    .update(`${invoiceId}:${fileId}`)
    .digest('hex')
    .slice(0, 12);

// uuid <-> 22 character id (keeps the WhatsApp link short)
const toShortId = (uuid) =>
  Buffer.from(String(uuid).replace(/-/g, ''), 'hex').toString('base64url');

const expandId = (value = '') => {
  const text = String(value);
  if (text.length !== 22) return text;
  const hex = Buffer.from(text, 'base64url').toString('hex');
  if (hex.length !== 32) return text;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

const isValidSig = (invoiceId, fileId, sig = '') => {
  const expected = Buffer.from(sign(invoiceId, fileId));
  const received = Buffer.from(String(sig));
  return expected.length === received.length && crypto.timingSafeEqual(expected, received);
};

const getBaseUrl = (req) =>
  (process.env.PUBLIC_API_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');

const buildFileLink = (req, invoiceId, fileId) =>
  `${getBaseUrl(req)}/api/invoices/share/${invoiceId}/${fileId}/${sign(invoiceId, fileId)}`;

const safeInvoiceName = (value) =>
  String(value || 'invoice').replace(/[^a-zA-Z0-9_-]+/g, '_');

// --------------------------------------------------
// SHORT CODE  (random 8 chars, created once per invoice, then reused)
//   https://yourdomain.com/p/aB3xK9qZ
// --------------------------------------------------

const ensureShortCode = async (invoice) => {
  if (invoice.short_code) return invoice.short_code;

  for (let i = 0; i < 5; i += 1) {
    const code = crypto.randomBytes(6).toString('base64url').slice(0, 8);
    try {
      await invoice.update({ short_code: code });
      return code;
    } catch (error) {
      if (error.name !== 'SequelizeUniqueConstraintError') throw error;
    }
  }

  throw new Error('Could not create short code');
};

const buildPdfLink = async (req, invoice) => {
  const code = await ensureShortCode(invoice);
  return `${getBaseUrl(req)}/p/${code}`;
};

// attachments (scan reports / images) get their own short code too
//   https://yourdomain.com/r/aB3xK9qZ
const buildAttachmentLink = async (req, file) => {
  const code = await ensureShortCode(file);
  return `${getBaseUrl(req)}/r/${code}`;
};

// --------------------------------------------------
// STREAM A FILE FROM SUPABASE (no redirect -> address bar keeps our short URL)
// --------------------------------------------------

const streamStorageFile = async (req, res, { storagePath, fileName, mimeType }) => {
  const { data, error } = await supabase.storage.from(getBucket()).download(storagePath);

  if (error || !data) throw error || new Error('File not found in storage');

  const buffer = Buffer.from(await data.arrayBuffer());
  const disposition = req.query.download ? 'attachment' : 'inline';
  const asciiName = String(fileName).replace(/[^a-zA-Z0-9._-]+/g, '_');

  res.setHeader('Content-Type', mimeType || 'application/octet-stream');
  res.setHeader('Content-Length', buffer.length);
  res.setHeader(
    'Content-Disposition',
    `${disposition}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`
  );
  res.setHeader('Cache-Control', 'private, max-age=300');

  return res.status(200).send(buffer);
};

const streamInvoicePdf = (req, res, invoice) =>
  streamStorageFile(req, res, {
    storagePath: invoice.pdf_storage_path,
    fileName: `${safeInvoiceName(invoice.invoice_number)}.pdf`,
    mimeType: 'application/pdf',
  });

const parseItems = (value) => {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      return [];
    }
  }
  return [];
};

const addressToText = (value) => {
  if (!value) return '';
  let obj = value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed.startsWith('{')) return trimmed;
    try {
      obj = JSON.parse(trimmed);
    } catch (error) {
      return trimmed;
    }
  }
  if (typeof obj !== 'object' || obj === null) return String(obj);
  return [obj.street, obj.city, obj.state, obj.zipCode || obj.zip_code, obj.country]
    .map((part) => String(part || '').trim())
    .filter(Boolean)
    .join(', ');
};

const toNumber = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

// --------------------------------------------------
// SHARE LINKS  ->  GET /api/invoices/:id/share-links
// --------------------------------------------------

exports.getInvoiceShareLinks = async (req, res) => {
  try {
    const { tenant_id } = req.user;

    const invoice = await Invoice.findOne({
      where: { id: req.params.id, tenant_id },
    });

    if (!invoice) {
      return res.status(404).json({ success: false, message: 'Invoice not found' });
    }

    const attachments = await InvoiceAttachment.findAll({
      where: { invoice_id: invoice.id, tenant_id },
      order: [['created_at', 'ASC']],
    });

    return res.status(200).json({
      success: true,
      data: {
        view_sig: sign(invoice.id, 'view'),
        short_id: toShortId(invoice.id),
        pdf_url: invoice.pdf_storage_path ? await buildPdfLink(req, invoice) : null,
        attachments: await Promise.all(
          attachments.map(async (file) => ({
            id: file.id,
            name: file.file_name,
            mime_type: file.mime_type,
            url: await buildAttachmentLink(req, file),
          }))
        ),
      },
    });
  } catch (error) {
    console.error('Get share links error:', error);

    return res.status(500).json({
      success: false,
      message: 'Failed to create share links',
      error: error.message,
    });
  }
};

// --------------------------------------------------
// PUBLIC INVOICE DATA  ->  GET /api/invoices/public/:id/:sig
// --------------------------------------------------

exports.getPublicInvoice = async (req, res) => {
  try {
    const id = expandId(req.params.id);
    const { sig } = req.params;

    if (!isValidSig(id, 'view', sig)) {
      return res.status(403).json({ success: false, message: 'Invalid invoice link' });
    }

    const invoice = await Invoice.findOne({ where: { id } });

    if (!invoice) {
      return res.status(404).json({ success: false, message: 'Invoice not found' });
    }

    const data = invoice.toJSON();

    let tenant = null;
    if (Tenant) {
      tenant = await Tenant.findOne({ where: { id: data.tenant_id } }).catch(() => null);
    }
    const t = tenant ? tenant.toJSON() : {};

    const attachments = await InvoiceAttachment.findAll({
      where: { invoice_id: invoice.id, tenant_id: data.tenant_id },
      order: [['created_at', 'ASC']],
    });

    const pdfUrl = data.pdf_storage_path ? await buildPdfLink(req, invoice) : null;

    return res.status(200).json({
      success: true,
      data: {
        company: {
          name: t.organization_name || data.upi_payee_name || '',
          logo_url: t.logo_url || '',
          email: t.email || '',
          gst: t.gst_number || '',
          location: [t.city || t.district, t.state].filter(Boolean).join(', '),
        },
        invoice: {
          number: data.invoice_number,
          type: data.type || 'sales',
          status: data.status || 'draft',
          issue_date: data.issue_date,
          due_date: data.due_date,
          paid_at: data.paid_at,
          currency: data.currency || 'INR',
          place_of_supply: data.place_of_supply || '',
          notes: data.notes || '',
          terms: data.terms || '',
        },
        customer: {
          name: data.client_name || '',
          email: data.client_email || '',
          phone: data.client_phone || '',
          address: addressToText(data.client_address),
          gst: data.client_gst || '',
        },
        items: parseItems(data.items).map((item) => ({
          name: item.name || item.description || '',
          unit: item.unit || '',
          quantity: toNumber(item.quantity ?? item.qty),
          price: toNumber(item.price ?? item.rate),
          discount: toNumber(item.discount),
          total: toNumber(item.total ?? item.amount),
        })),
        totals: {
          subtotal: toNumber(data.subtotal),
          discount_amount: toNumber(data.discount_amount),
          taxable_value: toNumber(data.taxable_value),
          tax_rate: toNumber(data.tax_rate),
          tax_amount: toNumber(data.tax_amount),
          shipping_charge: toNumber(data.shipping_charge),
          total: toNumber(data.total_amount ?? data.amount),
        },
        payment: {
          upi_id: data.upi_id || '',
          payee_name: data.upi_payee_name || t.organization_name || '',
          description: data.upi_description || 'Invoice payment',
        },
        files: {
          pdf_url: pdfUrl,
          attachments: await Promise.all(
            attachments.map(async (file) => ({
              id: file.id,
              name: file.file_name,
              mime_type: file.mime_type,
              size: file.file_size,
              url: await buildAttachmentLink(req, file),
            }))
          ),
        },
      },
    });
  } catch (error) {
    console.error('Public invoice error:', error);

    return res.status(500).json({
      success: false,
      message: 'Unable to load this invoice',
    });
  }
};

// --------------------------------------------------
// OPEN SHARED FILE  ->  GET /api/invoices/share/:id/:fileId/:sig   (PUBLIC)
// --------------------------------------------------

exports.openSharedInvoiceFile = async (req, res) => {
  try {
    const { id, fileId, sig } = req.params;

    if (!isValidSig(id, fileId, sig)) {
      return res.status(403).send('Invalid or expired link');
    }

    if (!supabase) {
      return res.status(503).send('Storage is not configured');
    }

    if (fileId === 'pdf') {
      const invoice = await Invoice.findOne({ where: { id } });

      if (!invoice?.pdf_storage_path) {
        return res.status(404).send('File not found');
      }

      return await streamInvoicePdf(req, res, invoice);
    }

    const attachment = await InvoiceAttachment.findOne({
      where: { id: fileId, invoice_id: id },
    });

    if (!attachment?.storage_path) {
      return res.status(404).send('File not found');
    }

    return await streamStorageFile(req, res, {
      storagePath: attachment.storage_path,
      fileName: attachment.file_name || 'attachment',
      mimeType: attachment.mime_type,
    });
  } catch (error) {
    console.error('Open shared file error:', error);
    return res.status(500).send('Unable to open this file');
  }
};

// --------------------------------------------------
// OPEN INVOICE PDF  ->  GET /api/invoices/pdf/:code/:filename   (PUBLIC)
// Older link format, still works.
// code = 22 char invoice id + 12 char signature, filename = INV-2026-0001.pdf
// --------------------------------------------------

exports.openInvoicePdfByCode = async (req, res) => {
  try {
    const code = String(req.params.code || '');
    const id = expandId(code.slice(0, 22));
    const sig = code.slice(22);

    if (!isValidSig(id, 'pdf', sig)) {
      return res.status(403).send('Invalid or expired link');
    }

    if (!supabase) {
      return res.status(503).send('Storage is not configured');
    }

    const invoice = await Invoice.findOne({ where: { id } });

    if (!invoice?.pdf_storage_path) {
      return res.status(404).send('PDF not found');
    }

    return await streamInvoicePdf(req, res, invoice);
  } catch (error) {
    console.error('Open invoice pdf error:', error);
    return res.status(500).send('Unable to open this PDF');
  }
};

// --------------------------------------------------
// OPEN SHORT PDF LINK  ->  GET /p/:code   (PUBLIC)
// also works as GET /api/invoices/p/:file  (a trailing ".pdf" is ignored)
// --------------------------------------------------

exports.openShortPdf = async (req, res) => {
  try {
    const code = String(req.params.code || req.params.file || '')
      .replace(/\.pdf$/i, '')
      .trim();

    if (!code || code.length > 12) return res.status(404).send('PDF not found');
    if (!supabase) return res.status(503).send('Storage is not configured');

    const invoice = await Invoice.findOne({ where: { short_code: code } });

    if (!invoice?.pdf_storage_path) {
      return res.status(404).send('PDF not found');
    }

    return await streamInvoicePdf(req, res, invoice);
  } catch (error) {
    console.error('Open short pdf error:', error);
    return res.status(500).send('Unable to open this PDF');
  }
};

// --------------------------------------------------
// OPEN SHORT ATTACHMENT LINK  ->  GET /r/:code   (PUBLIC)
// --------------------------------------------------

exports.openShortAttachment = async (req, res) => {
  try {
    const code = String(req.params.code || '').trim();

    if (!code || code.length > 12) return res.status(404).send('File not found');
    if (!supabase) return res.status(503).send('Storage is not configured');

    const attachment = await InvoiceAttachment.findOne({ where: { short_code: code } });

    if (!attachment?.storage_path) {
      return res.status(404).send('File not found');
    }

    return await streamStorageFile(req, res, {
      storagePath: attachment.storage_path,
      fileName: attachment.file_name || 'attachment',
      mimeType: attachment.mime_type,
    });
  } catch (error) {
    console.error('Open short attachment error:', error);
    return res.status(500).send('Unable to open this file');
  }
};

module.exports = {
  openShortAttachment: exports.openShortAttachment,
  openShortPdf: exports.openShortPdf,
  openInvoicePdfByCode: exports.openInvoicePdfByCode,
  getInvoiceShareLinks: exports.getInvoiceShareLinks,
  getPublicInvoice: exports.getPublicInvoice,
  openSharedInvoiceFile: exports.openSharedInvoiceFile,
};