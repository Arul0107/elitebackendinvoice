const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

// Use this ONLY if your current models/Item.js is wrong
// (e.g. it contains the ItemCategory code or tableName "item_categories").
const Item = sequelize.define(
  "Item",
  {
    id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
    tenant_id: { type: DataTypes.UUID, allowNull: false },
    type: { type: DataTypes.ENUM("goods", "service"), allowNull: false },
    name: { type: DataTypes.STRING(255), allowNull: false },
    sku: DataTypes.STRING(100),
    service_code: DataTypes.STRING(100),
    barcode: DataTypes.STRING(100),
    category: DataTypes.STRING(100),
    brand: DataTypes.STRING(100),
    unit: DataTypes.STRING(50),
    uqc: DataTypes.STRING(20),
    selling_price: { type: DataTypes.DECIMAL(12, 2), defaultValue: 0 },
    cost_price: { type: DataTypes.DECIMAL(12, 2), defaultValue: 0 },
    mrp: DataTypes.DECIMAL(12, 2),
    tax_rate: { type: DataTypes.DECIMAL(5, 2), defaultValue: 18 },
    hsn_code: DataTypes.STRING(50),
    sac_code: DataTypes.STRING(50),
    stock: { type: DataTypes.INTEGER, defaultValue: 0 },
    reorder_level: { type: DataTypes.INTEGER, defaultValue: 0 },
    weight: DataTypes.STRING(50),
    dimensions: DataTypes.STRING(100),
    duration: DataTypes.STRING(100),
    delivery_time: DataTypes.STRING(100),
    requires_approval: { type: DataTypes.BOOLEAN, defaultValue: false },
    description: DataTypes.TEXT,
    status: { type: DataTypes.ENUM("active", "inactive"), defaultValue: "active" },
    favorite: { type: DataTypes.BOOLEAN, defaultValue: false },
    created_by: DataTypes.UUID,
    updated_by: DataTypes.UUID,
  },
  {
    tableName: "items",
    timestamps: true,
    underscored: true,
  }
);

module.exports = Item;