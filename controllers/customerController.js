const Customer = require('../models/Customer');
const User = require('../models/User');
const { Op } = require('sequelize');

// ======================================================
// HELPERS
// ======================================================

const mapFields = (data) => {
  const mapping = {
    firstName: 'first_name',
    lastName: 'last_name',
    companyName: 'company_name',
    displayName: 'display_name',
    phoneType: 'phone_type',
    alternatePhone: 'alternate_phone',
    gstNumber: 'gst_number',
    panNumber: 'pan_number',
    taxRegistrationNumber: 'tax_registration_number',
    paymentTerms: 'payment_terms',
    creditLimit: 'credit_limit',
    openingBalance: 'opening_balance',
    enablePortal: 'enable_portal',
    portalLanguage: 'portal_language',
    billingAddress: 'billing_address',
    shippingAddress: 'shipping_address',
    contactPersons: 'contact_persons',
    socialLinks: 'social_links',
    internalNotes: 'internal_notes',
    lastContactDate: 'last_contact_date',
    nextFollowUpDate: 'next_follow_up_date'
  };

  const mapped = { ...data };

  Object.entries(mapping).forEach(([camel, snake]) => {
    if (mapped[camel] !== undefined) {
      mapped[snake] = mapped[camel];
      delete mapped[camel];
    }
  });

  return mapped;
};

const isValidStatus = (status) =>
  ['active', 'inactive', 'suspended'].includes(status);

// Obsolete fields sent by older frontend versions
const OBSOLETE_FIELDS = [
  'customer_type', 'customerType',
  'contact_type', 'contactType',
  'referral_code', 'referralCode',
  'commission_rate', 'commissionRate',
  'commission_type', 'commissionType'
];

// Fields the client must never be able to set
const PROTECTED_FIELDS = [
  'id',
  'tenant_id', 'tenantId',
  'created_by', 'createdBy',
  'created_at', 'createdAt',
  'updated_at', 'updatedAt'
];

const cleanBody = (body) => {
  const data = mapFields(body);
  [...OBSOLETE_FIELDS, ...PROTECTED_FIELDS].forEach((f) => delete data[f]);

  // INTEGER / DECIMAL / DATE / gender columns must get null, not an empty string
  ['age', 'gender', 'credit_limit', 'last_contact_date', 'next_follow_up_date'].forEach((f) => {
    if (data[f] === '') data[f] = null;
  });

  return data;
};

// Get the tenant of the logged-in user.
// Uses req.user.tenant_id if the auth middleware loaded it,
// otherwise reads it from the users table using the id in the token.
const getTenantId = async (req) => {
  if (req.user?.tenant_id) return req.user.tenant_id;

  const userId = req.user?.user_id || req.user?.id;
  if (!userId) return null;

  const user = await User.findByPk(userId, {
    attributes: ['id', 'tenant_id']
  });

  return user?.tenant_id || null;
};

const noTenant = (res) =>
  res.status(401).json({
    success: false,
    message: 'Tenant not found for the logged-in user'
  });

const handleSequelizeError = (error, res, fallback) => {
  if (error.name === 'SequelizeUniqueConstraintError') {
    return res.status(400).json({
      success: false,
      message: 'Duplicate entry found',
      errors: error.errors?.map((e) => e.message)
    });
  }

  if (error.name === 'SequelizeValidationError') {
    return res.status(400).json({
      success: false,
      message: 'Validation error',
      errors: error.errors?.map((e) => e.message)
    });
  }

  return res.status(500).json({
    success: false,
    message: error.message || fallback
  });
};

// ======================================================
// CONTROLLER
// ======================================================

const customerController = {

  // CREATE CUSTOMER
  create: async (req, res) => {
    try {
      const tenant_id = await getTenantId(req);
      const user_id = req.user?.user_id || req.user?.id;

      if (!tenant_id) return noTenant(res);

      const data = cleanBody(req.body);

      data.tenant_id = tenant_id;
      data.created_by = user_id;

      if (!data.display_name) {
        return res.status(400).json({
          success: false,
          message: 'Display name is required'
        });
      }

      if (data.status && !isValidStatus(data.status)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid status'
        });
      }

      if (data.email) {
        const existing = await Customer.findOne({
          where: { tenant_id, email: data.email }
        });

        if (existing) {
          return res.status(400).json({
            success: false,
            message: 'A customer with this email already exists'
          });
        }
      }

      const customer = await Customer.create(data);

      return res.status(201).json({
        success: true,
        message: 'Customer created successfully',
        data: customer
      });
    } catch (error) {
      console.error('Create customer error:', error);
      return handleSequelizeError(error, res, 'Failed to create customer');
    }
  },

  // GET ALL CUSTOMERS (only the logged-in user's tenant)
  getAll: async (req, res) => {
    try {
      const tenant_id = await getTenantId(req);

      if (!tenant_id) return noTenant(res);

      const {
        page = 1,
        limit = 20,
        search,
        status,
        favorite,
        sortBy = 'created_at',
        sortOrder = 'DESC'
      } = req.query;

      const where = { tenant_id };

      if (status && isValidStatus(status)) {
        where.status = status;
      }

      if (favorite === 'true') {
        where.favorite = true;
      }

      if (search) {
        where[Op.and] = [
          {
            [Op.or]: [
              { display_name: { [Op.like]: `%${search}%` } },
              { first_name: { [Op.like]: `%${search}%` } },
              { last_name: { [Op.like]: `%${search}%` } },
              { email: { [Op.like]: `%${search}%` } },
              { phone: { [Op.like]: `%${search}%` } },
              { company_name: { [Op.like]: `%${search}%` } },
              { gst_number: { [Op.like]: `%${search}%` } },
              { pan_number: { [Op.like]: `%${search}%` } }
            ]
          }
        ];
      }

      const allowedSortFields = [
        'created_at',
        'updated_at',
        'display_name',
        'company_name',
        'email'
      ];

      const safeSortBy = allowedSortFields.includes(sortBy)
        ? sortBy
        : 'created_at';

      const safeSortOrder =
        String(sortOrder).toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

      const currentPage = Math.max(1, parseInt(page, 10) || 1);
      const pageLimit = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
      const offset = (currentPage - 1) * pageLimit;

      const { count, rows } = await Customer.findAndCountAll({
        where,
        order: [[safeSortBy, safeSortOrder]],
        limit: pageLimit,
        offset
      });

      const [total, active, inactive, suspended, favorites] =
        await Promise.all([
          Customer.count({ where: { tenant_id } }),
          Customer.count({ where: { tenant_id, status: 'active' } }),
          Customer.count({ where: { tenant_id, status: 'inactive' } }),
          Customer.count({ where: { tenant_id, status: 'suspended' } }),
          Customer.count({ where: { tenant_id, favorite: true } })
        ]);

      return res.json({
        success: true,
        data: rows,
        stats: { total, active, inactive, suspended, favorites },
        pagination: {
          total: count,
          page: currentPage,
          limit: pageLimit,
          total_pages: Math.ceil(count / pageLimit)
        }
      });
    } catch (error) {
      console.error('Get all customers error:', error);

      return res.status(500).json({
        success: false,
        message: error.message || 'Failed to fetch customers'
      });
    }
  },

  // GET CUSTOMER BY ID
  getById: async (req, res) => {
    try {
      const tenant_id = await getTenantId(req);

      if (!tenant_id) return noTenant(res);

      const customer = await Customer.findOne({
        where: { id: req.params.id, tenant_id }
      });

      if (!customer) {
        return res.status(404).json({
          success: false,
          message: 'Customer not found'
        });
      }

      return res.json({ success: true, data: customer });
    } catch (error) {
      console.error('Get customer error:', error);

      return res.status(500).json({
        success: false,
        message: error.message || 'Failed to fetch customer'
      });
    }
  },

  // UPDATE CUSTOMER
  update: async (req, res) => {
    try {
      const { id } = req.params;
      const tenant_id = await getTenantId(req);

      if (!tenant_id) return noTenant(res);

      const customer = await Customer.findOne({
        where: { id, tenant_id }
      });

      if (!customer) {
        return res.status(404).json({
          success: false,
          message: 'Customer not found'
        });
      }

      // tenant_id, id and created_by are stripped, so a customer
      // can never be moved to another tenant through the body
      const data = cleanBody(req.body);

      if (data.status && !isValidStatus(data.status)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid status'
        });
      }

      if (data.display_name !== undefined && !data.display_name) {
        return res.status(400).json({
          success: false,
          message: 'Display name is required'
        });
      }

      if (data.email && data.email !== customer.email) {
        const existing = await Customer.findOne({
          where: {
            tenant_id,
            email: data.email,
            id: { [Op.ne]: id }
          }
        });

        if (existing) {
          return res.status(400).json({
            success: false,
            message: 'A customer with this email already exists'
          });
        }
      }

      await customer.update(data);

      return res.json({
        success: true,
        message: 'Customer updated successfully',
        data: customer
      });
    } catch (error) {
      console.error('Update customer error:', error);
      return handleSequelizeError(error, res, 'Failed to update customer');
    }
  },

  // DELETE CUSTOMER
  delete: async (req, res) => {
    try {
      const tenant_id = await getTenantId(req);

      if (!tenant_id) return noTenant(res);

      const customer = await Customer.findOne({
        where: { id: req.params.id, tenant_id }
      });

      if (!customer) {
        return res.status(404).json({
          success: false,
          message: 'Customer not found'
        });
      }

      await customer.destroy();

      return res.json({
        success: true,
        message: 'Customer deleted successfully'
      });
    } catch (error) {
      console.error('Delete customer error:', error);

      return res.status(500).json({
        success: false,
        message: error.message || 'Failed to delete customer'
      });
    }
  },

  // CUSTOMER STATISTICS
  getStats: async (req, res) => {
    try {
      const tenant_id = await getTenantId(req);

      if (!tenant_id) return noTenant(res);

      const [total, active, inactive, suspended, favorites, recent] =
        await Promise.all([
          Customer.count({ where: { tenant_id } }),
          Customer.count({ where: { tenant_id, status: 'active' } }),
          Customer.count({ where: { tenant_id, status: 'inactive' } }),
          Customer.count({ where: { tenant_id, status: 'suspended' } }),
          Customer.count({ where: { tenant_id, favorite: true } }),
          Customer.findAll({
            where: { tenant_id },
            order: [['created_at', 'DESC']],
            limit: 5,
            attributes: ['id', 'display_name', 'email', 'phone', 'created_at']
          })
        ]);

      return res.json({
        success: true,
        data: { total, active, inactive, suspended, favorites, recent }
      });
    } catch (error) {
      console.error('Get stats error:', error);

      return res.status(500).json({
        success: false,
        message: error.message || 'Failed to fetch stats'
      });
    }
  },

  // TOGGLE FAVORITE
  toggleFavorite: async (req, res) => {
    try {
      const tenant_id = await getTenantId(req);

      if (!tenant_id) return noTenant(res);

      const customer = await Customer.findOne({
        where: { id: req.params.id, tenant_id }
      });

      if (!customer) {
        return res.status(404).json({
          success: false,
          message: 'Customer not found'
        });
      }

      await customer.update({ favorite: !customer.favorite });

      return res.json({
        success: true,
        message: customer.favorite
          ? 'Added to favorites'
          : 'Removed from favorites',
        data: customer
      });
    } catch (error) {
      console.error('Toggle favorite error:', error);

      return res.status(500).json({
        success: false,
        message: error.message || 'Failed to toggle favorite'
      });
    }
  }
};

module.exports = customerController;