  // ---------------------------------------------------------------------------
  // ADD TO: backend/routes/invoiceRoutes.js
  //
  // 1) Put the "imports" block with your other requires at the top.
  // 2) Put the route BEFORE `module.exports = router;`
  // 3) Run:  npm i multer @supabase/supabase-js
  // 4) Add to .env:
  //      SUPABASE_URL=https://xxxx.supabase.co
  //      SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
  // 5) Create a Storage bucket in Supabase named "invoice-pdfs"
  // 6) Add the column (sequelize.sync() without alter will NOT add it):
  //      ALTER TABLE invoices ADD COLUMN pdf_storage_path VARCHAR(500) NULL;
  //    ...and add `pdf_storage_path: DataTypes.STRING` to your Invoice model,
  //    otherwise Sequelize silently ignores the field on update.
  // ---------------------------------------------------------------------------

  // ===== imports (add near the top of invoiceRoutes.js) =====
  const multer = require('multer');
  const { createClient } = require('@supabase/supabase-js');
  const { Invoice } = require('../models'); // <-- skip if already imported

  const supabaseAdmin = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );

  const PDF_BUCKET = 'invoice-pdfs';

  const pdfUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 15 * 1024 * 1024 },
    fileFilter: (req, file, cb) =>
      file.mimetype === 'application/pdf'
        ? cb(null, true)
        : cb(new Error('Only PDF files are allowed'))
  });

  // ===== route (add before module.exports = router) =====
  // Use the SAME auth middleware your other routes in this file use.
  // Example: if the file has `router.use(protect);` at the top, you don't need to add anything.
  // Otherwise add it as the 2nd argument below, e.g. router.post('/:id/pdf', protect, ...)
  router.post('/:id/pdf', (req, res) => {
    pdfUpload.single('file')(req, res, async (multerError) => {
      if (multerError) {
        return res.status(400).json({ success: false, message: multerError.message });
      }

      try {
        if (!req.file) {
          return res.status(400).json({ success: false, message: 'No PDF file uploaded' });
        }

        const { id } = req.params;
        const tenantId = req.user?.tenant_id;

        const invoice = await Invoice.findOne({
          where: tenantId ? { id, tenant_id: tenantId } : { id }
        });
        if (!invoice) {
          return res.status(404).json({ success: false, message: 'Invoice not found' });
        }

        const storagePath = `${tenantId || 'shared'}/${id}/${Date.now()}.pdf`;

        const { error: uploadError } = await supabaseAdmin.storage
          .from(PDF_BUCKET)
          .upload(storagePath, req.file.buffer, {
            contentType: 'application/pdf',
            upsert: true
          });
        if (uploadError) throw uploadError;

        await invoice.update({ pdf_storage_path: storagePath });

        const { data: signed } = await supabaseAdmin.storage
          .from(PDF_BUCKET)
          .createSignedUrl(storagePath, 60 * 60);

        return res.json({
          success: true,
          data: {
            invoice,
            pdf_storage_path: storagePath,
            pdf_url: signed?.signedUrl || null
          }
        });
      } catch (err) {
        console.error('Invoice PDF upload failed:', err);
        return res.status(500).json({
          success: false,
          message: err.message || 'Unable to save invoice PDF'
        });
      }
    });
  });