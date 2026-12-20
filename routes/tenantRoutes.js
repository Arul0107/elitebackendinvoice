
const express = require('express');
const { body } = require('express-validator');
const multer = require('multer');
const path = require('path');

const {
  protect,
  adminOnly
} = require('../middleware/auth');

const {
  createOrUpdateTenant,
  updateTenantById,
  getMyTenant,
  getTenantStatus,
  getAllTenants,
  getTenantById,
  deleteTenant,
  getTenantStats
} = require('../controllers/tenantController');

const router = express.Router();

// ======================================================
// MULTER CONFIGURATION
// ======================================================

const storage = multer.memoryStorage();

const upload = multer({
  storage,

  limits: {
    fileSize: 2 * 1024 * 1024 // 2MB
  },

  fileFilter: (req, file, cb) => {
    const allowedTypes = /jpeg|jpg|png|gif|webp/;

    const extname = allowedTypes.test(
      path.extname(file.originalname).toLowerCase()
    );

    const mimetype = allowedTypes.test(file.mimetype);

    if (mimetype && extname) {
      return cb(null, true);
    }

    cb(new Error('Only image files are allowed'));
  }
});

// ======================================================
// AUTHENTICATION MIDDLEWARE
// All routes below require authentication
// ======================================================

router.use(protect);

// ======================================================
// GET ALL TENANTS
// GET /api/tenants
// ADMIN ONLY
// ======================================================

router.get(
  '/',
  adminOnly,
  getAllTenants
);

// ======================================================
// GET TENANT STATUS
// GET /api/tenants/status
// ======================================================

router.get(
  '/status',
  getTenantStatus
);

// ======================================================
// GET MY TENANT DETAILS
// GET /api/tenants/me
// ======================================================

router.get(
  '/me',
  getMyTenant
);

// ======================================================
// GET TENANT BY ID
// GET /api/tenants/:id
// ======================================================

router.get(
  '/:id',
  getTenantById
);

// ======================================================
// UPDATE TENANT BY ID
// PUT /api/tenants/:id
// ======================================================

router.put(
  '/:id',
  upload.single('logo'),
  updateTenantById
);

// ======================================================
// DELETE TENANT
// DELETE /api/tenants/:id
// ADMIN ONLY
// ======================================================

router.delete(
  '/:id',
  adminOnly,
  deleteTenant
);

// ======================================================
// GET TENANT STATISTICS
// GET /api/tenants/:id/stats
// ======================================================

router.get(
  '/:id/stats',
  getTenantStats
);

// ======================================================
// CREATE OR UPDATE TENANT
// POST /api/tenants
// ======================================================

router.post(
  '/',
  upload.single('logo'),

  [
    body('organization_name')
      .notEmpty()
      .withMessage('Organization name is required')
      .isLength({
        min: 2,
        max: 255
      })
      .withMessage(
        'Organization name must be between 2 and 255 characters'
      ),

    body('street_address')
      .notEmpty()
      .withMessage('Street address is required'),

    body('district')
      .notEmpty()
      .withMessage('District is required'),

    body('gst_number')
      .optional({
        nullable: true,
        checkFalsy: true
      })
      .isString()
      .withMessage('GST number must be a valid string')
  ],

  createOrUpdateTenant
);

// ======================================================
// EXPORT ROUTER
// ======================================================

module.exports = router;
