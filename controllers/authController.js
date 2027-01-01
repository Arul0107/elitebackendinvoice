// controllers/authController.js
// Validation runs in routes/authRoutes.js.
// Forgot / reset / change password are in passwordController.js.
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Tenant = require('../models/Tenant');
const sequelize = require('../config/database');

const generateToken = (id) =>
  jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRE });

const DEFAULT_ENABLED_MODULES = {
  products: true,
  services: true,
  sales_invoice: true,
  purchase_invoice: true
};

const parseJSONField = (value, fallback = []) => {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
};

const parseEnabledModules = (value) => {
  const parsed = parseJSONField(value, {});
  const source = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};

  return Object.fromEntries(
    Object.entries(DEFAULT_ENABLED_MODULES).map(([key, fallback]) => [
      key,
      typeof source[key] === 'boolean' ? source[key] : fallback
    ])
  );
};

const formatTenant = (tenant) => {
  if (!tenant) return null;
  const data = typeof tenant.toJSON === 'function' ? tenant.toJSON() : { ...tenant };

  return {
    ...data,
    contact_numbers: parseJSONField(data.contact_numbers, []),
    tax_groups: parseJSONField(data.tax_groups, []),
    enabled_modules: parseEnabledModules(data.enabled_modules)
  };
};

const isSetupDone = (tenant) => Boolean(tenant?.street_address && tenant?.district);

const publicUser = (user) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  role: user.role,
  is_active: user.is_active
});

const findUserWithTenant = (id) =>
  User.findByPk(id, {
    attributes: { exclude: ['password'] },
    include: [{ model: Tenant, as: 'tenant' }]
  });

const serverError = (res, label, error) => {
  console.error(`${label}:`, error);
  return res.status(500).json({ success: false, message: 'Server error' });
};

// POST /api/auth/register
const register = async (req, res) => {
  let transaction;

  try {
    const { name, email, password, company } = req.body;
    transaction = await sequelize.transaction();

    const userExists = await User.findOne({ where: { email }, transaction });
    if (userExists) {
      await transaction.rollback();
      return res.status(400).json({ success: false, message: 'User already exists' });
    }

    const tenant = await Tenant.create(
      {
        organization_name: company,
        enabled_modules: { ...DEFAULT_ENABLED_MODULES },
        contact_numbers: [],
        tax_groups: [],
        subscription_status: 'trial',
        trial_ends_at: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000)
      },
      { transaction }
    );

    const user = await User.create(
      { name, email, password, tenant_id: tenant.id, role: 'admin' },
      { transaction }
    );

    await transaction.commit();

    const hasOrganization = isSetupDone(tenant);

    return res.status(201).json({
      success: true,
      data: {
        user: { ...publicUser(user), tenant_id: tenant.id },
        tenant: formatTenant(tenant),
        token: generateToken(user.id),
        hasOrganization,
        needsSetup: !hasOrganization
      }
    });
  } catch (error) {
    if (transaction && !transaction.finished) await transaction.rollback();
    return serverError(res, 'Registration error', error);
  }
};

// POST /api/auth/login
const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    const user = await User.findOne({
      where: { email },
      include: [{ model: Tenant, as: 'tenant' }]
    });

    if (!user || !user.is_active || !(await user.comparePassword(password))) {
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }

    const { tenant } = user;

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

    await user.update({ last_login_at: new Date() });

    const hasOrganization = isSetupDone(tenant);

    return res.json({
      success: true,
      access_token: generateToken(user.id),
      tenant_id: tenant.id,
      user: publicUser(user),
      tenant: formatTenant(tenant),
      hasOrganization,
      needsSetup: !hasOrganization
    });
  } catch (error) {
    return serverError(res, 'Login error', error);
  }
};

// GET /api/auth/me
const getMe = async (req, res) => {
  try {
    const user = await findUserWithTenant(req.user.id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const tenant = formatTenant(user.tenant);
    const hasOrganization = isSetupDone(tenant);

    return res.json({
      success: true,
      data: { user: publicUser(user), tenant, hasOrganization, needsSetup: !hasOrganization }
    });
  } catch (error) {
    return serverError(res, 'Get me error', error);
  }
};

// POST /api/auth/logout
const logout = (req, res) => res.json({ success: true, message: 'Logged out successfully' });

// GET /api/auth/organization
const getMyOrganization = async (req, res) => {
  try {
    const user = await findUserWithTenant(req.user.id);
    if (!user?.tenant) {
      return res.status(404).json({ success: false, message: 'Organization not found' });
    }

    const tenant = formatTenant(user.tenant);

    return res.json({
      success: true,
      data: { ...tenant, hasOrganization: isSetupDone(tenant) }
    });
  } catch (error) {
    return serverError(res, 'Get organization error', error);
  }
};

module.exports = { register, login, getMe, logout, getMyOrganization };