const { DataTypes } = require("sequelize");

// IMPORTANT: Item.js-la epdi sequelize import pannirukkeengalo, adhe path use pannunga.
// Common options:
//   require("../config/database")
//   require("../config/db")
//   const { sequelize } = require("../config/database")
const sequelize = require("../config/database");

const ItemCategory = sequelize.define(
  "ItemCategory",
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    tenant_id: {
      type: DataTypes.UUID,
      allowNull: false,
    },
    type: {
      type: DataTypes.ENUM("goods", "service"),
      allowNull: false,
    },
    name: {
      type: DataTypes.STRING(100),
      allowNull: false,
    },
    description: {
      type: DataTypes.TEXT,
      allowNull: true,
      defaultValue: "",
    },
    status: {
      type: DataTypes.ENUM("active", "inactive"),
      allowNull: false,
      defaultValue: "active",
    },
    created_by: {
      type: DataTypes.UUID,
      allowNull: true,
    },
    updated_by: {
      type: DataTypes.UUID,
      allowNull: true,
    },
  },
  {
    tableName: "item_categories",
    timestamps: true,
    underscored: true,
    indexes: [
      {
        unique: true,
        fields: ["tenant_id", "type", "name"],
      },
    ],
  }
);

module.exports = ItemCategory;