
const { validationResult } = require('express-validator');
const Tenant = require('../models/Tenant');
const User = require('../models/User');
const sequelize = require('../config/database');
const {
  uploadToSupabase,
  deleteFromSupabase
} = require('../middleware/upload');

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

  if (typeof value !== 'string') return value;

  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
};

const parseEnabledModules = (value, fallback = DEFAULT_ENABLED_MODULES) => {
  const parsed = parseJSONField(value, fallback);

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ...fallback };
  }

  return {
    products: typeof parsed.products === 'boolean'
      ? parsed.products : fallback.products,
    services: typeof parsed.services === 'boolean'
      ? parsed.services : fallback.services,
    sales_invoice: typeof parsed.sales_invoice === 'boolean'
      ? parsed.sales_invoice : fallback.sales_invoice,
    purchase_invoice: typeof parsed.purchase_invoice === 'boolean'
      ? parsed.purchase_invoice : fallback.purchase_invoice
  };
};

const formatTenantResponse = (tenant) => {
  if (!tenant) return null;

  const data = typeof tenant.toJSON === 'function'
    ? tenant.toJSON()
    : { ...tenant };

  return {
    ...data,
    contact_numbers: parseJSONField(data.contact_numbers, []),
    tax_groups: parseJSONField(data.tax_groups, []),
    enabled_modules: parseEnabledModules(data.enabled_modules)
  };
};

const extractLogoUrl = (result) => {
  if (!result) return null;
  if (typeof result === 'string') return result;

  return (
    result.publicUrl ||
    result.url ||
    result.data?.publicUrl ||
    null
  );
};

const createBusinessSlug = (name) =>
  name?.toLowerCase().trim().replace(/\s+/g, '-') || null;

// ======================================================
// CREATE OR UPDATE TENANT
// POST /api/tenants
// ======================================================

const createOrUpdateTenant = async (req, res) => {
  let transaction;

  try {
    const errors = validationResult(req);

    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        errors: errors.array()
      });
    }

    transaction = await sequelize.transaction();

    const {
      organization_name,
      industry,
      business_type,
      street_address,
      district,
      city,
      state,
      country,
      postal_code,
      gst_number,
      website,
      timezone,
      contact_numbers,
      tax_groups,
      enabled_modules
    } = req.body;

    let tenant = req.user.tenant_id
      ? await Tenant.findByPk(req.user.tenant_id, { transaction })
      : null;

    let logoUrl = tenant?.logo_url || null;

    if (req.file) {
      try {
        const uploadResult = await uploadToSupabase(req.file, 'logos');
        logoUrl = extractLogoUrl(uploadResult) || logoUrl;
      } catch (uploadError) {
        console.error('Logo upload error:', uploadError);
        throw new Error('Logo upload failed');
      }
    }

    const updateData = {
      organization_name,
      industry: industry ?? null,
      business_type: business_type ?? null,
      street_address: street_address ?? null,
      district: district ?? null,
      city: city ?? null,
      state: state ?? null,
      country: country || 'India',
      postal_code: postal_code ?? null,
      gst_number: gst_number ?? null,
      website: website ?? null,
      timezone: timezone || 'Asia/Kolkata (UTC+05:30)',
      contact_numbers: parseJSONField(contact_numbers, []),
      tax_groups: parseJSONField(tax_groups, []),
      logo_url: logoUrl,
      business_slug: createBusinessSlug(organization_name)
    };

    if (enabled_modules !== undefined) {
      updateData.enabled_modules = parseEnabledModules(enabled_modules);
    }

    if (tenant) {
      if (contact_numbers === undefined) {
        delete updateData.contact_numbers;
      }

      if (tax_groups === undefined) {
        delete updateData.tax_groups;
      }

      if (enabled_modules === undefined) {
        delete updateData.enabled_modules;
      }

      if (organization_name === undefined) {
        delete updateData.organization_name;
        delete updateData.business_slug;
      }

      await tenant.update(updateData, { transaction });
    } else {
      tenant = await Tenant.create(
        {
          ...updateData,
          enabled_modules: parseEnabledModules(enabled_modules),
          subscription_status: 'trial',
          trial_ends_at: new Date(
            Date.now() + 14 * 24 * 60 * 60 * 1000
          )
        },
        { transaction }
      );

      await User.update(
        { tenant_id: tenant.id },
        {
          where: { id: req.user.id },
          transaction
        }
      );
    }

    await transaction.commit();

    const updatedTenant = await Tenant.findByPk(tenant.id);

    return res.status(200).json({
      success: true,
      message: 'Organization saved successfully',
      data: {
        tenant: formatTenantResponse(updatedTenant),
        hasOrganization: true,
        needsSetup: false
      }
    });
  } catch (error) {
    if (transaction && !transaction.finished) {
      await transaction.rollback();
    }

    console.error('Create/update tenant error:', error);

    if (error.name === 'SequelizeUniqueConstraintError') {
      return res.status(400).json({
        success: false,
        message: 'Organization name already exists'
      });
    }

    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to save tenant'
    });
  }
};

// ======================================================
// UPDATE TENANT BY ID
// PUT /api/tenants/:id
// ======================================================

const updateTenantById = async (req, res) => {
  let transaction;

  try {
    transaction = await sequelize.transaction();

    const { id } = req.params;

    const tenant = await Tenant.findByPk(id, { transaction });

    if (!tenant) {
      await transaction.rollback();

      return res.status(404).json({
        success: false,
        message: 'Tenant not found'
      });
    }

    if (
      req.user.role !== 'admin' &&
      req.user.tenant_id !== tenant.id
    ) {
      await transaction.rollback();

      return res.status(403).json({
        success: false,
        message: 'Access denied'
      });
    }

    const updateData = {};

    const fields = [
      'organization_name',
      'industry',
      'business_type',
      'street_address',
      'district',
      'city',
      'state',
      'country',
      'postal_code',
      'gst_number',
      'website',
      'timezone'
    ];

    fields.forEach((field) => {
      if (req.body[field] !== undefined) {
        updateData[field] = req.body[field];
      }
    });

    if (req.body.contact_numbers !== undefined) {
      const contacts = parseJSONField(req.body.contact_numbers, []);

      if (!Array.isArray(contacts)) {
        throw new Error('contact_numbers must be an array');
      }

      updateData.contact_numbers = contacts;
    }

    if (req.body.tax_groups !== undefined) {
      const groups = parseJSONField(req.body.tax_groups, []);

      if (!Array.isArray(groups)) {
        throw new Error('tax_groups must be an array');
      }

      updateData.tax_groups = groups;
    }

    if (req.body.enabled_modules !== undefined) {
      updateData.enabled_modules = parseEnabledModules(
        req.body.enabled_modules,
        parseEnabledModules(tenant.enabled_modules)
      );
    }

    if (
      req.body.organization_name &&
      req.body.organization_name !== tenant.organization_name
    ) {
      updateData.business_slug = createBusinessSlug(
        req.body.organization_name
      );
    }

    if (req.file) {
      const uploadResult = await uploadToSupabase(req.file, 'logos');
      const newLogoUrl = extractLogoUrl(uploadResult);

      if (newLogoUrl) {
        updateData.logo_url = newLogoUrl;

        if (tenant.logo_url) {
          try {
            await deleteFromSupabase(tenant.logo_url);
          } catch (deleteError) {
            console.error('Old logo deletion error:', deleteError);
          }
        }
      }
    }

    await tenant.update(updateData, { transaction });

    await transaction.commit();

    const updatedTenant = await Tenant.findByPk(id);

    return res.status(200).json({
      success: true,
      message: 'Tenant updated successfully',
      data: formatTenantResponse(updatedTenant)
    });
  } catch (error) {
    if (transaction && !transaction.finished) {
      await transaction.rollback();
    }

    console.error('Update tenant error:', error);

    if (error.name === 'SequelizeUniqueConstraintError') {
      return res.status(400).json({
        success: false,
        message: 'Organization name already exists'
      });
    }

    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to update tenant'
    });
  }
};

// ======================================================
// GET MY TENANT
// GET /api/tenants/me
// ======================================================

const getMyTenant = async (req, res) => {
  try {
    if (!req.user?.tenant_id) {
      return res.status(404).json({
        success: false,
        message: 'Organization not found',
        hasOrganization: false,
        needsSetup: true,
        data: { tenant: null }
      });
    }

    const tenant = await Tenant.findByPk(req.user.tenant_id, {
      include: [{
        model: User,
        as: 'users',
        attributes: ['id', 'name', 'email', 'role', 'is_active']
      }]
    });

    if (!tenant) {
      return res.status(404).json({
        success: false,
        message: 'Organization not found',
        hasOrganization: false,
        needsSetup: true,
        data: { tenant: null }
      });
    }

    const hasOrganization = Boolean(
      tenant.street_address && tenant.district
    );

    return res.status(200).json({
      success: true,
      message: 'Tenant fetched successfully',
      data: {
        tenant: formatTenantResponse(tenant)
      },
      hasOrganization,
      needsSetup: !hasOrganization
    });
  } catch (error) {
    console.error('Get my tenant error:', error);

    return res.status(500).json({
      success: false,
      message: 'Failed to fetch tenant',
      error: error.message
    });
  }
};

// ======================================================
// GET TENANT STATUS
// ======================================================

const getTenantStatus = async (req, res) => {
  try {
    if (!req.user?.tenant_id) {
      return res.json({
        success: true,
        exists: false,
        hasOrganization: false,
        needsSetup: true,
        tenant: null
      });
    }

    const tenant = await Tenant.findByPk(req.user.tenant_id);

    if (!tenant) {
      return res.json({
        success: true,
        exists: false,
        hasOrganization: false,
        needsSetup: true,
        tenant: null
      });
    }

    const hasOrganization = Boolean(
      tenant.street_address && tenant.district
    );

    return res.json({
      success: true,
      exists: true,
      hasOrganization,
      needsSetup: !hasOrganization,
      tenant: formatTenantResponse(tenant)
    });
  } catch (error) {
    console.error('Get tenant status error:', error);

    return res.status(500).json({
      success: false,
      message: 'Failed to get tenant status'
    });
  }
};

// ======================================================
// GET ALL TENANTS
// ======================================================

const getAllTenants = async (req, res) => {
  try {
    const tenants = await Tenant.findAll({
      include: [{
        model: User,
        as: 'users',
        attributes: ['id', 'name', 'email', 'role']
      }],
      order: [['created_at', 'DESC']]
    });

    return res.json({
      success: true,
      data: tenants.map(formatTenantResponse)
    });
  } catch (error) {
    console.error('Get all tenants error:', error);

    return res.status(500).json({
      success: false,
      message: 'Failed to fetch tenants'
    });
  }
};

// ======================================================
// GET TENANT BY ID
// ======================================================

const getTenantById = async (req, res) => {
  try {
    const tenant = await Tenant.findByPk(req.params.id, {
      include: [{
        model: User,
        as: 'users',
        attributes: ['id', 'name', 'email', 'role', 'is_active']
      }]
    });

    if (!tenant) {
      return res.status(404).json({
        success: false,
        message: 'Tenant not found'
      });
    }

    if (
      req.user.role !== 'admin' &&
      req.user.tenant_id !== tenant.id
    ) {
      return res.status(403).json({
        success: false,
        message: 'Access denied'
      });
    }

    return res.json({
      success: true,
      data: formatTenantResponse(tenant)
    });
  } catch (error) {
    console.error('Get tenant by ID error:', error);

    return res.status(500).json({
      success: false,
      message: 'Failed to fetch tenant'
    });
  }
};

// ======================================================
// DELETE TENANT
// ======================================================

const deleteTenant = async (req, res) => {
  let transaction;

  try {
    transaction = await sequelize.transaction();

    const tenant = await Tenant.findByPk(req.params.id, {
      transaction
    });

    if (!tenant) {
      await transaction.rollback();

      return res.status(404).json({
        success: false,
        message: 'Tenant not found'
      });
    }

    await User.update(
      { tenant_id: null },
      {
        where: { tenant_id: tenant.id },
        transaction
      }
    );

    await tenant.destroy({ transaction });

    await transaction.commit();

    if (tenant.logo_url) {
      try {
        await deleteFromSupabase(tenant.logo_url);
      } catch (error) {
        console.error('Logo delete error:', error);
      }
    }

    return res.json({
      success: true,
      message: 'Tenant deleted successfully'
    });
  } catch (error) {
    if (transaction && !transaction.finished) {
      await transaction.rollback();
    }

    console.error('Delete tenant error:', error);

    return res.status(500).json({
      success: false,
      message: 'Failed to delete tenant'
    });
  }
};

// ======================================================
// GET TENANT STATS
// ======================================================

const getTenantStats = async (req, res) => {
  try {
    const tenant = await Tenant.findByPk(req.params.id);

    if (!tenant) {
      return res.status(404).json({
        success: false,
        message: 'Tenant not found'
      });
    }

    if (
      req.user.role !== 'admin' &&
      req.user.tenant_id !== tenant.id
    ) {
      return res.status(403).json({
        success: false,
        message: 'Access denied'
      });
    }

    const userCount = await User.count({
      where: { tenant_id: tenant.id }
    });

    return res.json({
      success: true,
      data: {
        tenant: formatTenantResponse(tenant),
        userCount
      }
    });
  } catch (error) {
    console.error('Get tenant stats error:', error);

    return res.status(500).json({
      success: false,
      message: 'Failed to fetch tenant statistics'
    });
  }
};

// ======================================================
// EXPORTS
// ======================================================

module.exports = {
  createOrUpdateTenant,
  updateTenantById,
  getMyTenant,
  getTenantStatus,
  getAllTenants,
  getTenantById,
  deleteTenant,
  getTenantStats
};
