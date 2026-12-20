const User = require('../models/User');
const Tenant = require('../models/Tenant');

// ======================================================
// HELPERS
// ======================================================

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

const formatTenant = (tenant) => {
  if (!tenant) return null;

  const data = typeof tenant.toJSON === 'function'
    ? tenant.toJSON()
    : { ...tenant };

  const modules = parseJSONField(data.enabled_modules, {});

  return {
    ...data,
    contact_numbers: parseJSONField(data.contact_numbers, []),
    tax_groups: parseJSONField(data.tax_groups, []),
    enabled_modules: {
      ...DEFAULT_ENABLED_MODULES,
      ...(modules && typeof modules === 'object' ? modules : {})
    }
  };
};

// Fields a user may change on their own profile.
// Fields that don't exist on your User model are skipped automatically.
// role, tenant_id, is_active and password can never be changed here.
const EDITABLE_FIELDS = [
  'name',
  'email',
  'phone',
  'avatar',
  'profile_image'
];

const buildProfileResponse = (user) => {
  const tenant = formatTenant(user.tenant);

  const hasOrganization = Boolean(
    tenant && tenant.street_address && tenant.district
  );

  const userData = user.toJSON();
  delete userData.password;
  delete userData.tenant;

  return {
    user: userData,
    tenant,
    hasOrganization,
    needsSetup: !hasOrganization
  };
};

const findUserWithTenant = (id) =>
  User.findByPk(id, {
    attributes: { exclude: ['password'] },
    include: [{ model: Tenant, as: 'tenant' }]
  });

// ======================================================
// GET MY PROFILE
// GET /api/profile
// ======================================================

const getProfile = async (req, res) => {
  try {
    const user = await findUserWithTenant(req.user.id);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    return res.json({
      success: true,
      data: buildProfileResponse(user)
    });
  } catch (error) {
    console.error('Get profile error:', error);

    return res.status(500).json({
      success: false,
      message: 'Failed to fetch profile',
      error: error.message
    });
  }
};

// ======================================================
// UPDATE MY PROFILE
// PUT /api/profile
// ======================================================

const updateProfile = async (req, res) => {
  try {
    const user = await User.findByPk(req.user.id);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    const modelFields = Object.keys(User.rawAttributes);
    const data = {};

    EDITABLE_FIELDS.forEach((field) => {
      if (modelFields.includes(field) && req.body[field] !== undefined) {
        data[field] = req.body[field];
      }
    });

    if (Object.keys(data).length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No valid fields to update'
      });
    }

    if (data.name !== undefined) {
      data.name = String(data.name).trim();

      if (!data.name) {
        return res.status(400).json({
          success: false,
          message: 'Name is required'
        });
      }
    }

    if (data.email !== undefined) {
      data.email = String(data.email).trim();

      if (!data.email) {
        return res.status(400).json({
          success: false,
          message: 'Email is required'
        });
      }

      // Login uses email globally, so it must be unique across all users
      if (data.email !== user.email) {
        const existing = await User.findOne({
          where: { email: data.email }
        });

        if (existing) {
          return res.status(400).json({
            success: false,
            message: 'A user with this email already exists'
          });
        }
      }
    }

    await user.update(data);

    const updated = await findUserWithTenant(req.user.id);

    return res.json({
      success: true,
      message: 'Profile updated successfully',
      data: buildProfileResponse(updated)
    });
  } catch (error) {
    console.error('Update profile error:', error);

    if (error.name === 'SequelizeUniqueConstraintError') {
      return res.status(400).json({
        success: false,
        message: 'Email already in use'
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
      message: 'Failed to update profile',
      error: error.message
    });
  }
};

module.exports = {
  getProfile,
  updateProfile
};