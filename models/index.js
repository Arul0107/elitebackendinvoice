// models/index.js
const { Model } = require('sequelize');
const sequelize = require('../config/database');

const Invoice = require('./Invoice');
const User = require('./User');
const Tenant = require('./Tenant');
const Template = require('./Template');
const Item = require('./Item');
const ItemCategory = require('./ItemCategory');

const models = { Invoice, User, Tenant, Template, Item, ItemCategory };

// Show exactly which export is wrong (not just "truthy")
const status = {};
Object.entries(models).forEach(([name, m]) => {
  const isModel = !!m && typeof m === 'function' && m.prototype instanceof Model;
  status[name] = isModel ? 'OK' : `NOT A MODEL (got ${typeof m}${m && typeof m === 'object' ? ': keys ' + Object.keys(m).join(',') : ''})`;
});
console.log('📦 Models loaded:', status);

Object.entries(status).forEach(([name, s]) => {
  if (s !== 'OK') {
    throw new Error(
      `models/${name}.js must end with "module.exports = ${name};" and ${name} must come from sequelize.define(...) or ${name}.init(...). Current: ${s}`
    );
  }
});

// ⭐ Tenant relationships (One-to-Many)
Tenant.hasMany(Invoice, { foreignKey: 'tenant_id' });
Tenant.hasMany(Template, { foreignKey: 'tenant_id' });
Tenant.hasMany(User, { foreignKey: 'tenant_id' });
Tenant.hasMany(Item, { foreignKey: 'tenant_id' });
Tenant.hasMany(ItemCategory, { foreignKey: 'tenant_id' });

// ⭐ Belongs to Tenant
Invoice.belongsTo(Tenant, { foreignKey: 'tenant_id' });
Template.belongsTo(Tenant, { foreignKey: 'tenant_id' });
User.belongsTo(Tenant, { foreignKey: 'tenant_id' });
Item.belongsTo(Tenant, { foreignKey: 'tenant_id' });
ItemCategory.belongsTo(Tenant, { foreignKey: 'tenant_id' });

// ⭐ Creator relations (User who created)
Invoice.belongsTo(User, { foreignKey: 'created_by', as: 'creator' });
Template.belongsTo(User, { foreignKey: 'created_by', as: 'creator' });
Item.belongsTo(User, { foreignKey: 'created_by', as: 'creator' });

// ⭐ User has many created items
User.hasMany(Invoice, { foreignKey: 'created_by', as: 'createdInvoices' });
User.hasMany(Template, { foreignKey: 'created_by', as: 'createdTemplates' });
User.hasMany(Item, { foreignKey: 'created_by', as: 'createdItems' });

// ⭐ Template - Invoice relationship (No foreign key constraint in DB)
Template.hasMany(Invoice, { foreignKey: 'template_id' });
Invoice.belongsTo(Template, { foreignKey: 'template_id' });

console.log('✅ Associations complete');

module.exports = { sequelize, Invoice, User, Tenant, Template, Item, ItemCategory };