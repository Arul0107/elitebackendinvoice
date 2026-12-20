// backend/models/InvoiceAttachment.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');
const Invoice = require('./Invoice');

const InvoiceAttachment = sequelize.define(
  'InvoiceAttachment',
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true
    },
    invoice_id: {
      type: DataTypes.UUID,
      allowNull: false
    },
    tenant_id: {
      type: DataTypes.UUID,
      allowNull: false
    },
    uploaded_by: {
      type: DataTypes.UUID,
      allowNull: true
    },
    file_name: {
      type: DataTypes.STRING(255),
      allowNull: false
    },
    mime_type: {
      type: DataTypes.STRING(100),
      allowNull: false
    },
    file_size: {
      type: DataTypes.BIGINT,
      allowNull: false
    },
    storage_path: {
      type: DataTypes.STRING(1000),
      allowNull: false
    }
  },
  {
    tableName: 'invoice_attachments',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
    underscored: true
  }
);

Invoice.hasMany(InvoiceAttachment, {
  foreignKey: 'invoice_id',
  as: 'attachments',
  onDelete: 'CASCADE'
});
InvoiceAttachment.belongsTo(Invoice, {
  foreignKey: 'invoice_id',
  as: 'invoice'
});

module.exports = InvoiceAttachment;