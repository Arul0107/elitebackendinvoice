// backend/controllers/expenseController.js
// Supports: list, create, update, delete expenses (per tenant)

const { Op } = require('sequelize');
const Expense = require('../models/Expense');

const toAmount = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : NaN;
};

// --------------------------------------------------
// GET ALL EXPENSES   GET /api/expenses?page=1&limit=100&search=&category=&from=&to=
// --------------------------------------------------
exports.getExpenses = async (req, res) => {
  try {
    const { tenant_id } = req.user;
    const { page = 1, limit = 100, search, category, from, to } = req.query;

    const pageNum = Math.max(parseInt(page, 10) || 1, 1);
    const limitNum = Math.min(Math.max(parseInt(limit, 10) || 100, 1), 1000);

    const where = { tenant_id };

    if (category) where.category = category;

    if (from || to) {
      where.expense_date = {};
      if (from) where.expense_date[Op.gte] = from;
      if (to) where.expense_date[Op.lte] = to;
    }

    if (search) {
      where[Op.or] = [
        { vendor: { [Op.like]: `%${search}%` } },
        { category: { [Op.like]: `%${search}%` } },
        { notes: { [Op.like]: `%${search}%` } },
      ];
    }

    const { count, rows } = await Expense.findAndCountAll({
      where,
      order: [
        ['expense_date', 'DESC'],
        ['created_at', 'DESC'],
      ],
      limit: limitNum,
      offset: (pageNum - 1) * limitNum,
    });

    return res.status(200).json({
      success: true,
      count: rows.length,
      total: count,
      totalPages: Math.ceil(count / limitNum),
      currentPage: pageNum,
      data: rows,
    });
  } catch (error) {
    console.error('Get expenses error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch expenses',
      error: error.message,
    });
  }
};

// --------------------------------------------------
// CREATE EXPENSE   POST /api/expenses
// --------------------------------------------------
exports.createExpense = async (req, res) => {
  try {
    const { tenant_id, id: user_id } = req.user;
    const { expense_date, category, vendor, payment_mode, amount, notes } = req.body;

    const value = toAmount(amount);
    if (Number.isNaN(value) || value <= 0) {
      return res.status(400).json({
        success: false,
        message: 'Amount must be greater than 0',
      });
    }

    if (!expense_date) {
      return res.status(400).json({
        success: false,
        message: 'Expense date is required',
      });
    }

    const expense = await Expense.create({
      tenant_id,
      created_by: user_id,
      expense_date,
      category: category || 'Other',
      vendor: vendor || '',
      payment_mode: payment_mode || 'Cash',
      amount: value,
      notes: notes || '',
    });

    return res.status(201).json({
      success: true,
      message: 'Expense added successfully',
      data: expense,
    });
  } catch (error) {
    console.error('Create expense error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to add expense',
      error: error.message,
    });
  }
};

// --------------------------------------------------
// UPDATE EXPENSE   PUT /api/expenses/:id
// --------------------------------------------------
exports.updateExpense = async (req, res) => {
  try {
    const { tenant_id } = req.user;

    const expense = await Expense.findOne({
      where: { id: req.params.id, tenant_id },
    });

    if (!expense) {
      return res.status(404).json({
        success: false,
        message: 'Expense not found',
      });
    }

    const { expense_date, category, vendor, payment_mode, amount, notes } = req.body;
    const updates = {};

    if (amount !== undefined) {
      const value = toAmount(amount);
      if (Number.isNaN(value) || value <= 0) {
        return res.status(400).json({
          success: false,
          message: 'Amount must be greater than 0',
        });
      }
      updates.amount = value;
    }

    if (expense_date !== undefined) updates.expense_date = expense_date;
    if (category !== undefined) updates.category = category || 'Other';
    if (vendor !== undefined) updates.vendor = vendor;
    if (payment_mode !== undefined) updates.payment_mode = payment_mode;
    if (notes !== undefined) updates.notes = notes;

    await expense.update(updates);

    return res.status(200).json({
      success: true,
      message: 'Expense updated successfully',
      data: expense,
    });
  } catch (error) {
    console.error('Update expense error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to update expense',
      error: error.message,
    });
  }
};

// --------------------------------------------------
// DELETE EXPENSE   DELETE /api/expenses/:id
// --------------------------------------------------
exports.deleteExpense = async (req, res) => {
  try {
    const { tenant_id } = req.user;

    const expense = await Expense.findOne({
      where: { id: req.params.id, tenant_id },
    });

    if (!expense) {
      return res.status(404).json({
        success: false,
        message: 'Expense not found',
      });
    }

    await expense.destroy();

    return res.status(200).json({
      success: true,
      message: 'Expense deleted successfully',
    });
  } catch (error) {
    console.error('Delete expense error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to delete expense',
      error: error.message,
    });
  }
};