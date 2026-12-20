// backend/routes/invoiceRoutes.js
const express = require('express');
const router = express.Router();
const multer = require('multer');

const { protect } = require('../middleware/auth');

const {
  createInvoice,
  getInvoices,
  getInvoiceById,
  updateInvoice,
  deleteInvoice,
  getInvoiceHistory,
  updateInvoiceStatus,
  uploadInvoicePdf,
  getInvoiceAttachments,
  uploadInvoiceAttachments,
  downloadInvoiceAttachment,
  deleteInvoiceAttachment,
} = require('../controllers/invoiceController');

const {
  getInvoiceShareLinks,
  getPublicInvoice,
  openSharedInvoiceFile,
  openInvoicePdfByCode,
  openShortPdf,
} = require('../controllers/invoiceShareController');

// .env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_BUCKET_NAME,
//       PUBLIC_API_URL, SHARE_SECRET

// --------------------------------------------------
// MULTER
// --------------------------------------------------

// Customer attachments (images + pdf), field name: "files"
const attachmentUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 10 },
  fileFilter: (req, file, cb) => {
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

    if (!allowedTypes.includes(file.mimetype)) {
      return cb(new Error('Only JPG, PNG, WEBP and PDF files are allowed'));
    }

    cb(null, true);
  },
});

// Generated invoice PDF (single file), field name: "file"
const pdfUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (req, file, cb) =>
    file.mimetype === 'application/pdf'
      ? cb(null, true)
      : cb(new Error('Only PDF files are allowed')),
});

// Turns multer errors into a clean 400 JSON response
const runUpload = (uploader) => (req, res, next) =>
  uploader(req, res, (err) =>
    err
      ? res.status(400).json({ success: false, message: err.message })
      : next()
  );

// --------------------------------------------------
// PUBLIC ROUTE (no login) - link opened by the customer from WhatsApp.
// Must stay ABOVE router.use(protect). It is protected by a signed link.
// --------------------------------------------------

// Shortest PDF link -> GET /api/invoices/p/INV-2026-0001-3fa9c2d41b.pdf
router.get('/p/:file', openShortPdf);

// Older PDF link (still works) -> GET /api/invoices/pdf/:code/INV-2026-0001.pdf
router.get('/pdf/:code/:filename', openInvoicePdfByCode);

// Invoice page data for the customer -> GET /api/invoices/public/:id/:sig
router.get('/public/:id/:sig', getPublicInvoice);

// Opens the PDF / an attachment -> GET /api/invoices/share/:id/:fileId/:sig
router.get('/share/:id/:fileId/:sig', openSharedInvoiceFile);

// --------------------------------------------------
// AUTHENTICATION (all routes below need login)
// --------------------------------------------------

router.use(protect);

// --------------------------------------------------
// INVOICE CRUD
// --------------------------------------------------

router.get('/', getInvoices);
router.post('/', createInvoice);

router.get('/:id', getInvoiceById);
router.put('/:id', updateInvoice);
router.delete('/:id', deleteInvoice);

// --------------------------------------------------
// STATUS + HISTORY + PDF
// --------------------------------------------------

router.patch('/:id/status', updateInvoiceStatus);
router.get('/:id/history', getInvoiceHistory);
router.post('/:id/pdf', runUpload(pdfUpload.single('file')), uploadInvoicePdf);

// Short links (PDF + attachments) for the WhatsApp message
router.get('/:id/share-links', getInvoiceShareLinks);

// --------------------------------------------------
// ATTACHMENTS
// --------------------------------------------------

router.get('/:id/attachments', getInvoiceAttachments);

router.post(
  '/:id/attachments',
  runUpload(attachmentUpload.array('files', 10)),
  uploadInvoiceAttachments
);

router.get('/:id/attachments/:attachmentId/download', downloadInvoiceAttachment);
router.delete('/:id/attachments/:attachmentId', deleteInvoiceAttachment);

module.exports = router;