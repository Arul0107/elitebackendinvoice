
const jwt = require('jsonwebtoken');
const { validationResult } = require('express-validator');
const User = require('../models/User');
const Tenant = require('../models/Tenant');
const sequelize = require('../config/database');

// ======================================================
// TOKEN
// ======================================================

const generateToken = (id) => {
  return jwt.sign(
    { id },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRE }
  );
};

// ======================================================
// DEFAULT MODULES
// ======================================================

const DEFAULT_ENABLED_MODULES = {
  products: true,
  services: true,
  sales_invoice: true,
  purchase_invoice: true
};

// ======================================================
// JSON HELPERS
// ======================================================

const parseJSONField = (value, fallback = []) => {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }

  if (typeof value !== 'string') {
    return value;
  }

  try {
    return JSON.parse(value);
  } catch (error) {
    return fallback;
  }
};

const parseEnabledModules = (value) => {
  const parsed = parseJSONField(value, {});

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    Array.isArray(parsed)
  ) {
    return { ...DEFAULT_ENABLED_MODULES };
  }

  return {
    products:
      typeof parsed.products === 'boolean'
        ? parsed.products
        : true,

    services:
      typeof parsed.services === 'boolean'
        ? parsed.services
        : true,

    sales_invoice:
      typeof parsed.sales_invoice === 'boolean'
        ? parsed.sales_invoice
        : true,

    purchase_invoice:
      typeof parsed.purchase_invoice === 'boolean'
        ? parsed.purchase_invoice
        : true
  };
};

// ======================================================
// FORMAT TENANT
// ======================================================

const formatTenant = (tenant) => {
  if (!tenant) return null;

  const data =
    typeof tenant.toJSON === 'function'
      ? tenant.toJSON()
      : { ...tenant };

  return {
    ...data,

    contact_numbers: parseJSONField(
      data.contact_numbers,
      []
    ),

    tax_groups: parseJSONField(
      data.tax_groups,
      []
    ),

    enabled_modules: parseEnabledModules(
      data.enabled_modules
    )
  };
};

// ======================================================
// REGISTER USER WITH TENANT
// POST /api/auth/register
// ======================================================

const register = async (req, res) => {
  let transaction;

  try {
    const errors = validationResult(req);

    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        errors: errors.array()
      });
    }

    const { name, email, password, company } = req.body;

    transaction = await sequelize.transaction();

    const userExists = await User.findOne({
      where: { email },
      transaction
    });

    if (userExists) {
      await transaction.rollback();

      return res.status(400).json({
        success: false,
        message: 'User already exists'
      });
    }

    // Create tenant
    const tenant = await Tenant.create(
      {
        organization_name: company,

        enabled_modules: {
          ...DEFAULT_ENABLED_MODULES
        },

        contact_numbers: [],
        tax_groups: [],

        subscription_status: 'trial',

        trial_ends_at: new Date(
          Date.now() + 14 * 24 * 60 * 60 * 1000
        )
      },
      { transaction }
    );

    // Create user
    const user = await User.create(
      {
        name,
        email,
        password,
        tenant_id: tenant.id,
        role: 'admin'
      },
      { transaction }
    );

    await transaction.commit();

    const userResponse = user.toJSON();
    delete userResponse.password;

    const formattedTenant = formatTenant(tenant);

    const hasOrganization = Boolean(
      tenant.street_address && tenant.district
    );

    return res.status(201).json({
      success: true,

      data: {
        user: userResponse,

        tenant: formattedTenant,

        token: generateToken(user.id),

        hasOrganization,

        needsSetup: !hasOrganization
      }
    });

  } catch (error) {
    if (transaction && !transaction.finished) {
      await transaction.rollback();
    }

    console.error('Registration error:', error);

    return res.status(500).json({
      success: false,
      message: 'Server error',
      error: error.message
    });
  }
};

// ======================================================
// LOGIN USER
// POST /api/auth/login
// ======================================================

const login = async (req, res) => {
  try {
    const errors = validationResult(req);

    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        errors: errors.array()
      });
    }

    const { email, password } = req.body;

    const user = await User.findOne({
      where: { email },

      include: [
        {
          model: Tenant,
          as: 'tenant'
        }
      ]
    });

    if (!user || !user.is_active) {
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials'
      });
    }

    const isPasswordValid = await user.comparePassword(password);

    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials'
      });
    }

    await user.update({
      last_login_at: new Date()
    });

    const tenant = user.tenant;

    if (!tenant) {
      return res.status(404).json({
        success: false,
        message: 'Organization not found. Please contact support.'
      });
    }

    if (tenant.subscription_status === 'suspended') {
      return res.status(403).json({
        success: false,
        message: 'Your organization account is suspended'
      });
    }

    const hasOrganization = Boolean(
      tenant.street_address && tenant.district
    );

    const userResponse = user.toJSON();
    delete userResponse.password;

    return res.json({
      success: true,

      access_token: generateToken(user.id),

      tenant_id: tenant.id,

      user: {
        id: userResponse.id,
        name: userResponse.name,
        email: userResponse.email,
        role: userResponse.role,
        is_active: userResponse.is_active
      },

      tenant: formatTenant(tenant),

      hasOrganization,

      needsSetup: !hasOrganization
    });

  } catch (error) {
    console.error('Login error:', error);

    return res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// ======================================================
// GET CURRENT USER
// GET /api/auth/me
// ======================================================

const getMe = async (req, res) => {
  try {
    const user = await User.findByPk(req.user.id, {
      attributes: {
        exclude: ['password']
      },

      include: [
        {
          model: Tenant,
          as: 'tenant'
        }
      ]
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    const tenantData = formatTenant(user.tenant);

    const hasOrganization = Boolean(
      tenantData &&
      tenantData.street_address &&
      tenantData.district
    );

    return res.status(200).json({
      success: true,

      data: {
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          is_active: user.is_active
        },

        tenant: tenantData,

        hasOrganization,

        needsSetup: !hasOrganization
      }
    });

  } catch (error) {
    console.error('Get me error:', error);

    return res.status(500).json({
      success: false,
      message: 'Failed to fetch current user',
      error: error.message
    });
  }
};

// ======================================================
// LOGOUT
// POST /api/auth/logout
// ======================================================

const logout = async (req, res) => {
  try {
    return res.json({
      success: true,
      message: 'Logged out successfully'
    });

  } catch (error) {
    console.error('Logout error:', error);

    return res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// ======================================================
// GET MY ORGANIZATION
// GET /api/auth/organization
// ======================================================

const getMyOrganization = async (req, res) => {
  try {
    const user = await User.findByPk(req.user.id, {
      include: [
        {
          model: Tenant,
          as: 'tenant'
        }
      ]
    });

    if (!user || !user.tenant) {
      return res.status(404).json({
        success: false,
        message: 'Organization not found'
      });
    }

    const tenant = formatTenant(user.tenant);

    const hasOrganization = Boolean(
      tenant.street_address && tenant.district
    );

    return res.json({
      success: true,

      data: {
        ...tenant,
        hasOrganization
      }
    });

  } catch (error) {
    console.error('Get organization error:', error);

    return res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// ======================================================
// CHANGE PASSWORD
// PUT /api/auth/change-password
// ======================================================

const changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    const user = await User.findByPk(req.user.id);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    const isMatch = await user.comparePassword(currentPassword);

    if (!isMatch) {
      return res.status(400).json({
        success: false,
        message: 'Current password is incorrect'
      });
    }

    user.password = newPassword;

    await user.save();

    return res.json({
      success: true,
      message: 'Password changed successfully'
    });

  } catch (error) {
    console.error('Change password error:', error);

    return res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// ======================================================
// FORGOT PASSWORD
// POST /api/auth/forgot-password
// ======================================================

const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;

    const user = await User.findOne({
      where: { email }
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    const resetToken = jwt.sign(
      { id: user.id },
      process.env.JWT_SECRET,
      { expiresIn: '1h' }
    );

    return res.json({
      success: true,
      message: 'Password reset email sent',

      // Remove this in production.
      resetToken
    });

  } catch (error) {
    console.error('Forgot password error:', error);

    return res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// ======================================================
// RESET PASSWORD
// POST /api/auth/reset-password
// ======================================================

const resetPassword = async (req, res) => {
  try {
    const { token, newPassword } = req.body;

    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET
    );

    const user = await User.findByPk(decoded.id);

    if (!user) {
      return res.status(400).json({
        success: false,
        message: 'Invalid token'
      });
    }

    user.password = newPassword;

    await user.save();

    return res.json({
      success: true,
      message: 'Password reset successfully'
    });

  } catch (error) {
    console.error('Reset password error:', error);

    return res.status(500).json({
      success: false,
      message: 'Invalid or expired token'
    });
  }
};

// ======================================================
// EXPORTS
// ======================================================

module.exports = {
  register,
  login,
  getMe,
  logout,
  getMyOrganization,
  changePassword,
  forgotPassword,
  resetPassword
};
