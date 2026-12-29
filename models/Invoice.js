// backend/models/Invoice.js
// IMPORTANT: a model file must NOT require controllers or routes.
// Only sequelize, DataTypes and (optionally) other models.
const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');
const Template = require('./Template');

// Allowed invoice statuses (keep in sync with the dropdown in Invoices.jsx
// and ALLOWED_STATUSES in invoiceController.js)
const INVOICE_STATUSES = ['draft', 'pending', 'approved', 'paid', 'overdue', 'cancelled'];

const Invoice = sequelize.define('Invoice', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true
  },

  invoice_number: {
    type: DataTypes.STRING(50),
    allowNull: false,
    unique: true
  },

  // Short public link code, e.g. aB3xK9qZ  ->  https://yourdomain.com/p/aB3xK9qZ
  // DB: ALTER TABLE invoices ADD COLUMN short_code VARCHAR(12) NULL UNIQUE;
  short_code: {
    type: DataTypes.STRING(12),
    allowNull: true,
    unique: true
  },

  type: {
    type: DataTypes.STRING(30),
    defaultValue: 'sales'
  },

  customer_id: {
    type: DataTypes.UUID,
    allowNull: true
  },

  client_name: DataTypes.STRING(255),
  client_email: DataTypes.STRING(255),
  client_company: DataTypes.STRING(255),

  client_address: {
    type: DataTypes.TEXT,
    allowNull: true
  },

  client_gst: {
    type: DataTypes.STRING(50),
    defaultValue: ''
  },

  client_phone: DataTypes.STRING(30),

  // AGE + GENDER (patient / customer details)
  // DB: ALTER TABLE invoices ADD COLUMN age INT NULL, ADD COLUMN gender VARCHAR(30) NULL;
  age: {
    type: DataTypes.INTEGER,
    allowNull: true
  },

  gender: {
    type: DataTypes.STRING(30),
    allowNull: true
  },

  // REFERRING PHYSICIAN
  // DB: ALTER TABLE invoices ADD COLUMN referring_physician VARCHAR(255) NULL;
  referring_physician: {
    type: DataTypes.STRING(255),
    allowNull: true
  },

  items: {
    type: DataTypes.JSON,
    defaultValue: []
  },

  amount: {
    type: DataTypes.DECIMAL(12, 2),
    defaultValue: 0
  },

  subtotal: {
    type: DataTypes.DECIMAL(12, 2),
    defaultValue: 0
  },

  tax_rate: {
    type: DataTypes.DECIMAL(5, 2),
    defaultValue: 18
  },

  tax_amount: {
    type: DataTypes.DECIMAL(12, 2),
    defaultValue: 0
  },

  discount: {
    type: DataTypes.DECIMAL(5, 2),
    defaultValue: 0
  },

  discount_amount: {
    type: DataTypes.DECIMAL(12, 2),
    defaultValue: 0
  },

  taxable_value: {
    type: DataTypes.DECIMAL(12, 2),
    defaultValue: 0
  },

  shipping_charge: {
    type: DataTypes.DECIMAL(12, 2),
    defaultValue: 0
  },

  total_amount: {
    type: DataTypes.DECIMAL(12, 2),
    defaultValue: 0
  },

  currency: {
    type: DataTypes.STRING(10),
    defaultValue: 'INR'
  },

  place_of_supply: {
    type: DataTypes.STRING(100),
    defaultValue: ''
  },

  shipping_address: DataTypes.TEXT,

  terms: {
    type: DataTypes.TEXT,
    defaultValue: ''
  },

  notes: {
    type: DataTypes.TEXT,
    defaultValue: ''
  },

  // Invoice status: draft | pending | approved | paid | overdue | cancelled
  status: {
    type: DataTypes.STRING(20),
    allowNull: false,
    defaultValue: 'draft',
    validate: {
      isIn: {
        args: [INVOICE_STATUSES],
        msg: `Status must be one of: ${INVOICE_STATUSES.join(', ')}`
      }
    }
  },

  due_date: DataTypes.DATE,
  issue_date: DataTypes.DATE,

  // Set automatically by the controller when status becomes "paid"
  paid_at: DataTypes.DATE,

  // Payment QR (UPI)
  upi_id: DataTypes.STRING(100),

  upi_payee_name: {
    type: DataTypes.STRING(255),
    defaultValue: ''
  },

  upi_description: {
    type: DataTypes.STRING(255),
    defaultValue: 'Invoice payment'
  },

  upi_qr_url: DataTypes.STRING(500),
  upi_transaction_id: DataTypes.STRING(100),
  upi_payment_status: DataTypes.STRING(20),
  upi_payment_date: DataTypes.DATE,

  template_id: DataTypes.UUID,

  // Supabase PDF storage
  pdf_storage_path: {
    type: DataTypes.STRING(1000),
    allowNull: true
  },

  // Legacy long signed URL. No longer written; the app uses the short_code link.
  pdf_url: {
    type: DataTypes.TEXT,
    allowNull: true
  },

  pdf_version: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0
  },

  tenant_id: {
    type: DataTypes.UUID,
    allowNull: false
  },

  created_by: DataTypes.UUID

}, {
  tableName: 'invoices',
  timestamps: true,
  createdAt: 'created_at',
  updatedAt: 'updated_at',
  underscored: true
});

// Template association
Invoice.belongsTo(Template, {
  foreignKey: 'template_id',
  as: 'template'
});

Template.hasMany(Invoice, {
  foreignKey: 'template_id',
  as: 'invoices'
});

Invoice.STATUSES = INVOICE_STATUSES;

module.exports = Invoice;