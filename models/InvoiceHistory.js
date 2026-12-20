
const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const InvoiceHistory = sequelize.define('InvoiceHistory', {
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

  edited_by: {
    type: DataTypes.UUID,
    allowNull: true
  },

  action: {
    type: DataTypes.STRING(30),
    allowNull: false
  },

  description: {
    type: DataTypes.TEXT,
    allowNull: true
  },

  version: {
    type: DataTypes.INTEGER,
    defaultValue: 1
  },

  old_data: {
    type: DataTypes.JSON,
    allowNull: true
  },

  new_data: {
    type: DataTypes.JSON,
    allowNull: true
  },

  pdf_storage_path: {
    type: DataTypes.STRING(1000),
    allowNull: true
  },

  pdf_url: {
    type: DataTypes.TEXT,
    allowNull: true
  }

}, {
  tableName: 'invoice_histories',
  timestamps: true,
  createdAt: 'created_at',
  updatedAt: false,
  underscored: true
});

module.exports = InvoiceHistory;
