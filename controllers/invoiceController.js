// backend/controllers/invoiceController.js
// Supports:
// 1. Get all invoices
// 2. Get invoice by ID
// 3. Create invoice
// 4. Edit / Update invoice (status + UPI payment QR fields + age/gender + referring physician)
// 5. Update status only
// 6. Invoice edit history
// 7. Upload generated PDF to Supabase Storage
// 8. Invoice attachments (list, upload, download, delete)
// 9. Delete invoice (also removes its attachments)

const { Op } = require('sequelize');

const Invoice = require('../models/Invoice');
const Template = require('../models/Template');
const InvoiceHistory = require('../models/InvoiceHistory');
const InvoiceAttachment = require('../models/InvoiceAttachment');
const supabase = require('../config/supabase');

// --------------------------------------------------
// HELPERS
// --------------------------------------------------

const ALLOWED_STATUSES = ['draft', 'pending', 'approved', 'paid', 'overdue', 'cancelled'];
const UPI_ID_REGEX = /^[\w.\-]{2,}@[a-zA-Z]{2,}$/;
const SIGNED_URL_SECONDS = 60 * 60;

const getBucket = () => process.env.SUPABASE_BUCKET_NAME || 'invoice-saas';

const pick = (obj, ...keys) => {
  for (const key of keys) {
    if (obj?.[key] !== undefined && obj?.[key] !== null) {
      return obj[key];
    }
  }
  return undefined;
};

const num = (value, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

const asText = (value) =>
  value && typeof value === 'object'
    ? JSON.stringify(value)
    : (value ?? '');

// Empty / whitespace-only string -> null, otherwise trimmed string
const cleanText = (value) => {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  return text === '' ? null : text;
};

const safeName = (name = 'file') =>
  String(name)
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(-120) || 'file';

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

const normalizeBody = (body = {}) => {
  const total = pick(body, 'total_amount', 'total', 'grandTotal');

  const data = {
    invoice_number: pick(body, 'invoice_number', 'invoiceNumber'),
    type: pick(body, 'type', 'invoice_type'),
    template_id: pick(body, 'template_id', 'templateId'),
    customer_id: pick(body, 'customer_id', 'customerId', 'vendorId'),

    client_name: pick(body, 'client_name', 'customerName', 'vendorName'),
    client_email: pick(body, 'client_email', 'customerEmail'),
    client_company: pick(body, 'client_company', 'customerCompany'),
    client_address: pick(body, 'client_address', 'customerAddress'),
    client_gst: pick(body, 'client_gst', 'gst', 'gstNumber'),
    client_phone: pick(body, 'client_phone', 'customerPhone'),

    // AGE + GENDER (accept camelCase from frontend and snake_case from any other client)
    age: pick(body, 'age', 'customerAge', 'client_age'),
    gender: pick(body, 'gender', 'customerGender', 'client_gender'),

    // REFERRING PHYSICIAN (camelCase from frontend, snake_case from any other client)
    referring_physician: pick(body, 'referring_physician', 'referringPhysician'),

    items: body.items,

    amount: pick(body, 'amount'),
    subtotal: pick(body, 'subtotal'),
    tax_rate: pick(body, 'tax_rate', 'taxRate'),
    tax_amount: pick(body, 'tax_amount', 'taxAmount'),
    discount: pick(body, 'discount'),
    discount_amount: pick(body, 'discount_amount', 'discountAmount'),
    taxable_value: pick(body, 'taxable_value', 'taxableValue'),
    shipping_charge: pick(body, 'shipping_charge', 'shippingCharge'),
    total_amount: total,
    currency: pick(body, 'currency'),

    place_of_supply: pick(body, 'place_of_supply', 'placeOfSupply'),
    shipping_address: pick(body, 'shipping_address', 'shippingAddress'),
    terms: pick(body, 'terms', 'termsAndConditions'),
    notes: pick(body, 'notes'),
    status: pick(body, 'status'),

    due_date: pick(body, 'due_date', 'dueDate'),
    issue_date: pick(body, 'issue_date', 'invoiceDate'),

    upi_id: pick(body, 'upi_id', 'upiId'),
    upi_payee_name: pick(body, 'upi_payee_name', 'upiPayeeName'),
    upi_description: pick(body, 'upi_description', 'upiDescription'),
  };

  Object.keys(data).forEach((key) => {
    if (data[key] === undefined) delete data[key];
  });

  return data;
};

const validateStatusAndUpi = (body) => {
  if (body.status !== undefined && !ALLOWED_STATUSES.includes(String(body.status).toLowerCase())) {
    return `Invalid status. Allowed: ${ALLOWED_STATUSES.join(', ')}`;
  }

  if (body.upi_id !== undefined && body.upi_id !== null && String(body.upi_id).trim() !== '') {
    if (!UPI_ID_REGEX.test(String(body.upi_id).trim())) {
      return 'Invalid UPI ID format (example: name@bank)';
    }
  }

  return null;
};

const attachTemplateData = (invoiceJson) => {
  const template = invoiceJson.template || {};
  const total = invoiceJson.total_amount ?? invoiceJson.amount ?? 0;

  return {
    ...invoiceJson,

    items: parseItems(invoiceJson.items),

    company_name: template.company_name || '',
    company_logo_url: template.company_logo_url || '',
    company_details: template.company_details || {},
    colors: template.colors || null,
    typography: template.typography || null,
    sections: template.sections || null,
    layout: template.layout || 'modern',
    invoice_title: template.invoice_title || 'INVOICE',

    template: undefined,

    type: invoiceJson.type || invoiceJson.invoice_type || 'sales',
    invoiceNumber: invoiceJson.invoice_number,
    customerId: invoiceJson.customer_id,
    customerName: invoiceJson.client_name,
    vendorName: invoiceJson.client_name,
    customerEmail: invoiceJson.client_email,
    customerPhone: invoiceJson.client_phone,
    customerAddress: invoiceJson.client_address,
    gst: invoiceJson.client_gst,

    // AGE + GENDER aliases for the frontend
    age: invoiceJson.age ?? null,
    gender: invoiceJson.gender ?? null,

    // REFERRING PHYSICIAN alias for the frontend
    referringPhysician: invoiceJson.referring_physician || '',

    invoiceDate: invoiceJson.issue_date,
    dueDate: invoiceJson.due_date,
    placeOfSupply: invoiceJson.place_of_supply,
    shippingAddress: invoiceJson.shipping_address,
    taxRate: invoiceJson.tax_rate,
    taxAmount: invoiceJson.tax_amount,
    discountAmount: invoiceJson.discount_amount,
    taxableValue: invoiceJson.taxable_value,
    shippingCharge: invoiceJson.shipping_charge,
    total,
    status: invoiceJson.status || 'draft',

    upiId: invoiceJson.upi_id || '',
    upiPayeeName: invoiceJson.upi_payee_name || '',
    upiDescription: invoiceJson.upi_description || '',
    paidAt: invoiceJson.paid_at || null,
  };
};

const withAttachmentUrl = async (row) => {
  const json = row.toJSON ? row.toJSON() : row;

  const { data, error } = await supabase.storage
    .from(getBucket())
    .createSignedUrl(json.storage_path, SIGNED_URL_SECONDS);

  if (error) console.error('Attachment signed URL error:', error.message);

  return { ...json, signed_url: data?.signedUrl || null };
};

// --------------------------------------------------
// GET ALL INVOICES
// --------------------------------------------------

exports.getInvoices = async (req, res) => {
  try {
    const { tenant_id } = req.user;
    const { page = 1, limit = 100, search, status } = req.query;

    const offset = (page - 1) * limit;
    const where = { tenant_id };

    if (status) where.status = status;

    if (search) {
      where[Op.or] = [
        { invoice_number: { [Op.like]: `%${search}%` } },
        { client_name: { [Op.like]: `%${search}%` } },
        { client_company: { [Op.like]: `%${search}%` } },
        { referring_physician: { [Op.like]: `%${search}%` } },
      ];
    }

    const { count, rows } = await Invoice.findAndCountAll({
      where,
      include: [{ model: Template, as: 'template' }],
      order: [['created_at', 'DESC']],
      limit: parseInt(limit, 10),
      offset: parseInt(offset, 10),
    });

    const data = rows.map((invoice) =>
      attachTemplateData(invoice.toJSON())
    );

    return res.status(200).json({
      success: true,
      count: data.length,
      totalPages: Math.ceil(count / limit),
      currentPage: parseInt(page, 10),
      limit: parseInt(limit, 10),
      data,
    });
  } catch (error) {
    console.error('Get invoices error:', error);

    return res.status(500).json({
      success: false,
      message: 'Failed to fetch invoices',
      error: error.message,
    });
  }
};

// --------------------------------------------------
// GET SINGLE INVOICE
// --------------------------------------------------

exports.getInvoiceById = async (req, res) => {
  try {
    const { id } = req.params;
    const { tenant_id } = req.user;

    const invoice = await Invoice.findOne({
      where: { id, tenant_id },
      include: [{ model: Template, as: 'template' }],
    });

    if (!invoice) {
      return res.status(404).json({
        success: false,
        message: 'Invoice not found',
      });
    }

    return res.status(200).json({
      success: true,
      data: attachTemplateData(invoice.toJSON()),
    });
  } catch (error) {
    console.error('Get invoice error:', error);

    return res.status(500).json({
      success: false,
      message: 'Failed to fetch invoice',
      error: error.message,
    });
  }
};

// --------------------------------------------------
// CREATE INVOICE
// --------------------------------------------------

exports.createInvoice = async (req, res) => {
  try {
    const { tenant_id, id: user_id } = req.user;
    const body = normalizeBody(req.body);

    if (!body.invoice_number) {
      return res.status(400).json({
        success: false,
        message: 'Invoice number is required',
      });
    }

    const validationError = validateStatusAndUpi(body);
    if (validationError) {
      return res.status(400).json({
        success: false,
        message: validationError,
      });
    }

    const total = num(body.total_amount ?? body.amount);
    const status = body.status ? String(body.status).toLowerCase() : 'draft';

    const invoiceData = {
      tenant_id,
      created_by: user_id,

      invoice_number: body.invoice_number,
      type: body.type || 'sales',
      template_id: body.template_id || null,
      customer_id: body.customer_id || null,

      client_name: body.client_name || '',
      client_email: body.client_email || '',
      client_company: body.client_company || '',
      client_address: asText(body.client_address),
      client_gst: body.client_gst || '',
      client_phone: body.client_phone || '',

      // AGE + GENDER
      age: body.age !== undefined && body.age !== '' && body.age !== null ? Number(body.age) : null,
      gender: body.gender || null,

      // REFERRING PHYSICIAN
      referring_physician: cleanText(body.referring_physician),

      items: parseItems(body.items),

      amount: num(body.amount ?? total),
      subtotal: num(body.subtotal),
      tax_rate: num(body.tax_rate, 18),
      tax_amount: num(body.tax_amount),
      discount: num(body.discount),
      discount_amount: num(body.discount_amount),
      taxable_value: num(body.taxable_value),
      shipping_charge: num(body.shipping_charge),
      total_amount: total,
      currency: body.currency || 'INR',

      place_of_supply: body.place_of_supply || '',
      shipping_address: asText(body.shipping_address),
      terms: body.terms || '',
      notes: body.notes || '',
      status,
      paid_at: status === 'paid' ? new Date() : null,

      due_date: body.due_date || null,
      issue_date: body.issue_date || new Date(),

      upi_id: body.upi_id ? String(body.upi_id).trim() : null,
      upi_payee_name: body.upi_payee_name || '',
      upi_description: body.upi_description || 'Invoice payment',
    };

    const invoice = await Invoice.create(invoiceData);

    await InvoiceHistory.create({
      invoice_id: invoice.id,
      tenant_id,
      edited_by: user_id,
      action: 'created',
      description: 'Invoice created',
      version: 1,
      old_data: null,
      new_data: invoice.toJSON(),
    });

    const fullInvoice = await Invoice.findOne({
      where: { id: invoice.id },
      include: [{ model: Template, as: 'template' }],
    });

    return res.status(201).json({
      success: true,
      message: 'Invoice created successfully',
      data: attachTemplateData(fullInvoice.toJSON()),
    });
  } catch (error) {
    console.error('Create invoice error:', error);

    if (error.name === 'SequelizeUniqueConstraintError') {
      return res.status(409).json({
        success: false,
        message: 'Invoice number already exists',
      });
    }

    return res.status(500).json({
      success: false,
      message: 'Failed to create invoice',
      error: error.message,
    });
  }
};

// --------------------------------------------------
// UPDATE / EDIT INVOICE
// --------------------------------------------------

exports.updateInvoice = async (req, res) => {
  try {
    const { id } = req.params;
    const { tenant_id, id: user_id } = req.user;

    const invoice = await Invoice.findOne({
      where: { id, tenant_id },
    });

    if (!invoice) {
      return res.status(404).json({
        success: false,
        message: 'Invoice not found',
      });
    }

    const oldSnapshot = invoice.toJSON();
    const body = normalizeBody(req.body);

    const validationError = validateStatusAndUpi(body);
    if (validationError) {
      return res.status(400).json({
        success: false,
        message: validationError,
      });
    }

    if (body.client_address !== undefined) {
      body.client_address = asText(body.client_address);
    }

    if (body.shipping_address !== undefined) {
      body.shipping_address = asText(body.shipping_address);
    }

    if (body.items !== undefined) {
      if (typeof body.items === 'string') {
        try {
          body.items = JSON.parse(body.items);
        } catch (error) {
          return res.status(400).json({
            success: false,
            message: 'Invalid invoice items format',
          });
        }
      }
      if (!Array.isArray(body.items)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid invoice items format',
        });
      }
    }

    // normalize age + gender
    if (body.age !== undefined) {
      body.age = body.age === '' || body.age === null ? null : Number(body.age);
    }
    if (body.gender !== undefined) {
      body.gender = body.gender || null;
    }

    // normalize referring physician (empty -> null)
    if (body.referring_physician !== undefined) {
      body.referring_physician = cleanText(body.referring_physician);
    }

    if (body.status !== undefined) {
      body.status = String(body.status).toLowerCase();
      if (body.status === 'paid' && !invoice.paid_at) body.paid_at = new Date();
      if (body.status !== 'paid') body.paid_at = null;
    }

    if (body.upi_id !== undefined) {
      body.upi_id = String(body.upi_id || '').trim() || null;
    }

    invoice.set(body);
    if (body.items !== undefined) invoice.changed('items', true);
    await invoice.save();

    const newSnapshot = invoice.toJSON();

    const statusChanged = (oldSnapshot.status || 'draft') !== (newSnapshot.status || 'draft');
    const otherFieldsEdited = Object.keys(body).some(
      (key) => !['status', 'paid_at'].includes(key)
    );

    const changes = [];
    if ((oldSnapshot.upi_id || '') !== (newSnapshot.upi_id || '')) {
      changes.push('payment QR (UPI) updated');
    }
    if ((oldSnapshot.age ?? null) !== (newSnapshot.age ?? null)) {
      changes.push('age updated');
    }
    if ((oldSnapshot.gender ?? null) !== (newSnapshot.gender ?? null)) {
      changes.push('gender updated');
    }
    if ((oldSnapshot.referring_physician || '') !== (newSnapshot.referring_physician || '')) {
      changes.push('referring physician updated');
    }

    if (statusChanged) {
      await InvoiceHistory.create({
        invoice_id: invoice.id,
        tenant_id,
        edited_by: user_id,
        action: 'status_changed',
        description: `Status changed from ${oldSnapshot.status || 'draft'} to ${newSnapshot.status}`,
        version: (Number(invoice.pdf_version) || 0) + 1,
        old_data: { status: oldSnapshot.status || 'draft', paid_at: oldSnapshot.paid_at || null },
        new_data: { status: newSnapshot.status, paid_at: newSnapshot.paid_at || null },
      });
    }

    if (otherFieldsEdited || !statusChanged) {
      await InvoiceHistory.create({
        invoice_id: invoice.id,
        tenant_id,
        edited_by: user_id,
        action: 'updated',
        description: changes.length
          ? `Invoice edited: ${changes.join(', ')}`
          : 'Invoice details edited',
        version: (Number(invoice.pdf_version) || 0) + 1,
        old_data: oldSnapshot,
        new_data: newSnapshot,
      });
    }

    const updatedInvoice = await Invoice.findOne({
      where: { id, tenant_id },
      include: [{ model: Template, as: 'template' }],
    });

    return res.status(200).json({
      success: true,
      message: 'Invoice updated successfully',
      data: attachTemplateData(updatedInvoice.toJSON()),
    });
  } catch (error) {
    console.error('Update invoice error:', error);

    return res.status(500).json({
      success: false,
      message: 'Failed to update invoice',
      error: error.message,
    });
  }
};

// --------------------------------------------------
// UPDATE STATUS ONLY
// --------------------------------------------------

exports.updateInvoiceStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { tenant_id, id: user_id } = req.user;
    const status = String(req.body?.status || '').toLowerCase().trim();

    if (!ALLOWED_STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status. Allowed: ${ALLOWED_STATUSES.join(', ')}`,
      });
    }

    const invoice = await Invoice.findOne({ where: { id, tenant_id } });

    if (!invoice) {
      return res.status(404).json({
        success: false,
        message: 'Invoice not found',
      });
    }

    const previousStatus = invoice.status || 'draft';
    const previousPaidAt = invoice.paid_at || null;

    if (previousStatus !== status) {
      await invoice.update({
        status,
        paid_at: status === 'paid' ? (invoice.paid_at || new Date()) : null,
      });

      await InvoiceHistory.create({
        invoice_id: invoice.id,
        tenant_id,
        edited_by: user_id,
        action: 'status_changed',
        description: `Status changed from ${previousStatus} to ${status}`,
        version: (Number(invoice.pdf_version) || 0) + 1,
        old_data: { status: previousStatus, paid_at: previousPaidAt },
        new_data: { status, paid_at: invoice.paid_at || null },
      });
    }

    const fresh = await Invoice.findOne({
      where: { id, tenant_id },
      include: [{ model: Template, as: 'template' }],
    });

    return res.status(200).json({
      success: true,
      message: 'Invoice status updated',
      data: attachTemplateData(fresh.toJSON()),
    });
  } catch (error) {
    console.error('Update invoice status error:', error);

    return res.status(500).json({
      success: false,
      message: 'Failed to update invoice status',
      error: error.message,
    });
  }
};

// --------------------------------------------------
// GET INVOICE EDIT HISTORY
// --------------------------------------------------

exports.getInvoiceHistory = async (req, res) => {
  try {
    const { tenant_id } = req.user;

    const invoice = await Invoice.findOne({
      where: {
        id: req.params.id,
        tenant_id,
      },
    });

    if (!invoice) {
      return res.status(404).json({
        success: false,
        message: 'Invoice not found',
      });
    }

    const rows = await InvoiceHistory.findAll({
      where: {
        invoice_id: invoice.id,
        tenant_id,
      },
      order: [['created_at', 'DESC']],
    });

    return res.status(200).json({
      success: true,
      data: rows,
    });
  } catch (error) {
    console.error('Invoice history error:', error);

    return res.status(500).json({
      success: false,
      message: 'Failed to fetch invoice history',
      error: error.message,
    });
  }
};

// --------------------------------------------------
// UPLOAD GENERATED PDF TO SUPABASE STORAGE
// --------------------------------------------------

// --------------------------------------------------
// UPLOAD GENERATED PDF TO SUPABASE STORAGE
// --------------------------------------------------

exports.uploadInvoicePdf = async (req, res) => {
  try {
    const { tenant_id, id: user_id } = req.user;

    const invoice = await Invoice.findOne({
      where: {
        id: req.params.id,
        tenant_id,
      },
    });

    if (!invoice) {
      return res.status(404).json({
        success: false,
        message: 'Invoice not found',
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'PDF file is required',
      });
    }

    if (!supabase) {
      return res.status(503).json({
        success: false,
        message: 'Supabase storage is not configured',
      });
    }

    const bucket = getBucket();

    const safeFolder = (invoice.client_name || 'Customer')
      .normalize('NFKD')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 80) || 'Customer';

    const safeInvoice = String(
      invoice.invoice_number || invoice.id
    ).replace(/[^a-zA-Z0-9_-]+/g, '_');

    const nextVersion = (Number(invoice.pdf_version) || 0) + 1;

    const fileName =
      `${safeInvoice}${nextVersion > 1 ? `-v${nextVersion}` : ''}.pdf`;

    const storagePath =
      `${tenant_id}/${safeFolder}/${safeInvoice}/${fileName}`;

    // ✅ FIX: upsert: true (already exists error varadhu; overwrite aagum)
    const { error: uploadError } = await supabase.storage
      .from(bucket)
      .upload(storagePath, req.file.buffer, {
        contentType: 'application/pdf',
        upsert: true,
      });

    if (uploadError) throw uploadError;

    const { data: signedData, error: signedError } =
      await supabase.storage
        .from(bucket)
        .createSignedUrl(storagePath, 60 * 60 * 24 * 365);

    if (signedError) throw signedError;

    await invoice.update({
      pdf_storage_path: storagePath,
      pdf_url: signedData?.signedUrl || null,
      pdf_version: nextVersion,
    });

    await InvoiceHistory.create({
      invoice_id: invoice.id,
      tenant_id,
      edited_by: user_id,
      action: 'pdf_saved',
      description: `PDF version ${nextVersion} saved to Supabase`,
      version: nextVersion,
      old_data: null,
      new_data: null,
      pdf_storage_path: storagePath,
      pdf_url: signedData?.signedUrl || null,
    });

    return res.status(200).json({
      success: true,
      message: 'Invoice PDF saved to Supabase',
      data: {
        pdf_storage_path: storagePath,
        pdf_url: signedData?.signedUrl || null,
        pdf_version: nextVersion,
      },
    });
  } catch (error) {
    console.error('Invoice PDF upload error:', error);

    return res.status(500).json({
      success: false,
      message: 'Failed to save invoice PDF',
      error: error.message,
    });
  }
};
// --------------------------------------------------
// ATTACHMENTS: LIST
// --------------------------------------------------

exports.getInvoiceAttachments = async (req, res) => {
  try {
    const { tenant_id } = req.user;

    const invoice = await Invoice.findOne({
      where: { id: req.params.id, tenant_id },
    });

    if (!invoice) {
      return res.status(404).json({
        success: false,
        message: 'Invoice not found',
      });
    }

    if (!supabase) {
      return res.status(503).json({
        success: false,
        message: 'Supabase storage is not configured',
      });
    }

    const rows = await InvoiceAttachment.findAll({
      where: { invoice_id: invoice.id, tenant_id },
      order: [['created_at', 'DESC']],
    });

    const data = await Promise.all(rows.map(withAttachmentUrl));

    return res.status(200).json({ success: true, data });
  } catch (error) {
    console.error('Get attachments error:', error);

    return res.status(500).json({
      success: false,
      message: 'Failed to fetch attachments',
      error: error.message,
    });
  }
};

// --------------------------------------------------
// ATTACHMENTS: UPLOAD
// --------------------------------------------------

exports.uploadInvoiceAttachments = async (req, res) => {
  const uploadedPaths = [];

  try {
    const { tenant_id, id: user_id } = req.user;

    const invoice = await Invoice.findOne({
      where: { id: req.params.id, tenant_id },
    });

    if (!invoice) {
      return res.status(404).json({
        success: false,
        message: 'Invoice not found',
      });
    }

    if (!supabase) {
      return res.status(503).json({
        success: false,
        message: 'Supabase storage is not configured',
      });
    }

    const files = req.files || [];

    if (!files.length) {
      return res.status(400).json({
        success: false,
        message: 'No files uploaded',
      });
    }

    const created = [];

    for (const file of files) {
      const storagePath =
        `${tenant_id}/attachments/${invoice.id}/` +
        `${Date.now()}-${Math.round(Math.random() * 1e6)}-${safeName(file.originalname)}`;

      const { error: uploadError } = await supabase.storage
        .from(getBucket())
        .upload(storagePath, file.buffer, {
          contentType: file.mimetype,
          upsert: false,
        });

      if (uploadError) throw uploadError;
      uploadedPaths.push(storagePath);

      const row = await InvoiceAttachment.create({
        invoice_id: invoice.id,
        tenant_id,
        uploaded_by: user_id,
        file_name: file.originalname,
        mime_type: file.mimetype,
        file_size: file.size,
        storage_path: storagePath,
      });

      created.push(await withAttachmentUrl(row));
    }

    return res.status(201).json({
      success: true,
      message: 'Attachments uploaded successfully',
      data: created,
    });
  } catch (error) {
    console.error('Upload attachments error:', error);

    if (uploadedPaths.length && supabase) {
      await supabase.storage
        .from(getBucket())
        .remove(uploadedPaths)
        .catch(() => {});
    }

    return res.status(500).json({
      success: false,
      message: 'Failed to upload attachments',
      error: error.message,
    });
  }
};

// --------------------------------------------------
// ATTACHMENTS: DOWNLOAD
// --------------------------------------------------

exports.downloadInvoiceAttachment = async (req, res) => {
  try {
    const { tenant_id } = req.user;
    const { id, attachmentId } = req.params;

    const attachment = await InvoiceAttachment.findOne({
      where: { id: attachmentId, invoice_id: id, tenant_id },
    });

    if (!attachment) {
      return res.status(404).json({
        success: false,
        message: 'Attachment not found',
      });
    }

    if (!supabase) {
      return res.status(503).json({
        success: false,
        message: 'Supabase storage is not configured',
      });
    }

    const { data, error } = await supabase.storage
      .from(getBucket())
      .download(attachment.storage_path);

    if (error || !data) throw error || new Error('File not found in storage');

    const buffer = Buffer.from(await data.arrayBuffer());
    const fileName = attachment.file_name || 'attachment';

    res.setHeader('Content-Type', attachment.mime_type || 'application/octet-stream');
    res.setHeader('Content-Length', buffer.length);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${safeName(fileName)}"; filename*=UTF-8''${encodeURIComponent(fileName)}`
    );
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');

    return res.status(200).send(buffer);
  } catch (error) {
    console.error('Download attachment error:', error);

    return res.status(500).json({
      success: false,
      message: 'Failed to download attachment',
      error: error.message,
    });
  }
};

// --------------------------------------------------
// ATTACHMENTS: DELETE
// --------------------------------------------------

exports.deleteInvoiceAttachment = async (req, res) => {
  try {
    const { tenant_id } = req.user;
    const { id, attachmentId } = req.params;

    const attachment = await InvoiceAttachment.findOne({
      where: { id: attachmentId, invoice_id: id, tenant_id },
    });

    if (!attachment) {
      return res.status(404).json({
        success: false,
        message: 'Attachment not found',
      });
    }

    if (supabase) {
      const { error } = await supabase.storage
        .from(getBucket())
        .remove([attachment.storage_path]);

      if (error) console.error('Storage remove failed:', error.message);
    }

    await attachment.destroy();

    return res.status(200).json({
      success: true,
      message: 'Attachment deleted successfully',
    });
  } catch (error) {
    console.error('Delete attachment error:', error);

    return res.status(500).json({
      success: false,
      message: 'Failed to delete attachment',
      error: error.message,
    });
  }
};

// --------------------------------------------------
// DELETE INVOICE
// --------------------------------------------------

exports.deleteInvoice = async (req, res) => {
  try {
    const { id } = req.params;
    const { tenant_id } = req.user;

    const invoice = await Invoice.findOne({
      where: { id, tenant_id },
    });

    if (!invoice) {
      return res.status(404).json({
        success: false,
        message: 'Invoice not found',
      });
    }

    const attachments = await InvoiceAttachment.findAll({
      where: { invoice_id: invoice.id, tenant_id },
    });

    if (attachments.length) {
      if (supabase) {
        const { error } = await supabase.storage
          .from(getBucket())
          .remove(attachments.map((item) => item.storage_path));

        if (error) console.error('Attachment storage cleanup failed:', error.message);
      }

      await InvoiceAttachment.destroy({
        where: { invoice_id: invoice.id, tenant_id },
      });
    }

    await invoice.destroy();

    return res.status(200).json({
      success: true,
      message: 'Invoice deleted successfully',
    });
  } catch (error) {
    console.error('Delete invoice error:', error);

    return res.status(500).json({
      success: false,
      message: 'Failed to delete invoice',
      error: error.message,
    });
  }
};

// --------------------------------------------------
// EXPORT CONTROLLERS
// --------------------------------------------------

module.exports = {
  getInvoices: exports.getInvoices,
  getInvoiceById: exports.getInvoiceById,
  createInvoice: exports.createInvoice,
  updateInvoice: exports.updateInvoice,
  updateInvoiceStatus: exports.updateInvoiceStatus,
  getInvoiceHistory: exports.getInvoiceHistory,
  uploadInvoicePdf: exports.uploadInvoicePdf,
  getInvoiceAttachments: exports.getInvoiceAttachments,
  uploadInvoiceAttachments: exports.uploadInvoiceAttachments,
  downloadInvoiceAttachment: exports.downloadInvoiceAttachment,
  deleteInvoiceAttachment: exports.deleteInvoiceAttachment,
  deleteInvoice: exports.deleteInvoice,
};