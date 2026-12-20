/* ==========================================================================
   EXPENSE MODULE (MySQL + Sequelize)
   Split this file into the 4 parts below.
   ========================================================================== */


/* --------------------------------------------------------------------------
   1) SQL  (run in phpMyAdmin)
   --------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS expenses (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  created_by CHAR(36) NULL,
  expense_date DATE NOT NULL,
  category VARCHAR(100) NOT NULL DEFAULT 'Other',
  vendor VARCHAR(255) NULL,
  payment_mode VARCHAR(50) NULL,
  amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  notes TEXT NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_expenses_tenant_date (tenant_id, expense_date)
);

-------------------------------------------------------------------------- */


/* --------------------------------------------------------------------------
   2) backend/models/Expense.js
   -------------------------------------------------------------------------- */

const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const Expense = sequelize.define('Expense', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  tenant_id: { type: DataTypes.UUID, allowNull: false },
  created_by: DataTypes.UUID,
  expense_date: { type: DataTypes.DATEONLY, allowNull: false },
  category: { type: DataTypes.STRING(100), allowNull: false, defaultValue: 'Other' },
  vendor: DataTypes.STRING(255),
  payment_mode: DataTypes.STRING(50),
  amount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
  notes: DataTypes.TEXT
}, {
  tableName: 'expenses',
  timestamps: true,
  createdAt: 'created_at',
  updatedAt: 'updated_at',
  underscored: true
});

module.exports = Expense;


/* --------------------------------------------------------------------------
   3) backend/controllers/expenseController.js
   -------------------------------------------------------------------------- */

// const Expense = require('../models/Expense');

exports.getExpenses = async (req, res) => {
  try {
    const { tenant_id } = req.user;
    const { page = 1, limit = 100 } = req.query;
    const offset = (Number(page) - 1) * Number(limit);

    const { count, rows } = await Expense.findAndCountAll({
      where: { tenant_id },
      order: [['expense_date', 'DESC'], ['created_at', 'DESC']],
      limit: parseInt(limit, 10),
      offset
    });

    return res.status(200).json({
      success: true,
      count: rows.length,
      total: count,
      data: rows
    });
  } catch (error) {
    console.error('Get expenses error:', error);
    return res.status(500).json({ success: false, message: 'Failed to fetch expenses', error: error.message });
  }
};

exports.createExpense = async (req, res) => {
  try {
    const { tenant_id, id: user_id } = req.user;
    const { expense_date, category, vendor, payment_mode, amount, notes } = req.body;

    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      return res.status(400).json({ success: false, message: 'Amount must be greater than 0' });
    }
    if (!expense_date) {
      return res.status(400).json({ success: false, message: 'Expense date is required' });
    }

    const expense = await Expense.create({
      tenant_id,
      created_by: user_id,
      expense_date,
      category: category || 'Other',
      vendor: vendor || '',
      payment_mode: payment_mode || 'Cash',
      amount: value,
      notes: notes || ''
    });

    return res.status(201).json({ success: true, message: 'Expense added', data: expense });
  } catch (error) {
    console.error('Create expense error:', error);
    return res.status(500).json({ success: false, message: 'Failed to add expense', error: error.message });
  }
};

exports.deleteExpense = async (req, res) => {
  try {
    const { tenant_id } = req.user;
    const expense = await Expense.findOne({ where: { id: req.params.id, tenant_id } });
    if (!expense) return res.status(404).json({ success: false, message: 'Expense not found' });

    await expense.destroy();
    return res.status(200).json({ success: true, message: 'Expense deleted' });
  } catch (error) {
    console.error('Delete expense error:', error);
    return res.status(500).json({ success: false, message: 'Failed to delete expense', error: error.message });
  }
};


/* --------------------------------------------------------------------------
   4) backend/routes/expenseRoutes.js
   -------------------------------------------------------------------------- */

// const express = require('express');
// const router = express.Router();
// const { protect } = require('../middleware/auth');
// const { getExpenses, createExpense, deleteExpense } = require('../controllers/expenseController');
//
// router.use(protect);
// router.get('/', getExpenses);
// router.post('/', createExpense);
// router.delete('/:id', deleteExpense);
//
// module.exports = router;

// In server.js / app.js add:
// app.use('/api/expenses', require('./routes/expenseRoutes'));


/* --------------------------------------------------------------------------
   5) frontend: add this to src/api/api.js (before "export default api")
   --------------------------------------------------------------------------

export const expenseAPI = {
  getAll: (params) => api.get('/expenses', { params }),
  create: (data) => api.post('/expenses', data),
  delete: (id) => api.delete(`/expenses/${id}`),
};

-------------------------------------------------------------------------- */