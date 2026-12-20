const { Op } = require('sequelize');
const ItemCategory = require('../models/ItemCategory');
const Item = require('../models/Item');

const getTenantId = req => req.user?.tenant_id;
const getUserId = req =>
  req.user?.user_id || req.user?.id || null;

const itemCategoryController = {
  // CREATE CATEGORY
  create: async (req, res) => {
    try {
      const tenant_id = getTenantId(req);

      if (!tenant_id) {
        return res.status(401).json({
          success: false,
          message: 'Tenant context missing'
        });
      }

      const {
        name,
        description = '',
        type,
        status = 'active'
      } = req.body;

      if (!name?.trim()) {
        return res.status(400).json({
          success: false,
          message: 'Category name is required'
        });
      }

      if (!['goods', 'service'].includes(type)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid category type'
        });
      }

      const duplicate = await ItemCategory.findOne({
        where: {
          tenant_id,
          type,
          name: name.trim()
        }
      });

      if (duplicate) {
        return res.status(409).json({
          success: false,
          message: 'Category already exists'
        });
      }

      const category = await ItemCategory.create({
        tenant_id,
        type,
        name: name.trim(),
        description,
        status,
        created_by: getUserId(req),
        updated_by: getUserId(req)
      });

      return res.status(201).json({
        success: true,
        message: 'Category created successfully',
        data: category
      });

    } catch (error) {
      console.error('Create category:', error);

      return res.status(500).json({
        success: false,
        message: 'Failed to create category'
      });
    }
  },

  // GET ALL CATEGORIES
  getAll: async (req, res) => {
    try {
      const tenant_id = getTenantId(req);

      if (!tenant_id) {
        return res.status(401).json({
          success: false,
          message: 'Tenant context missing'
        });
      }

      const { type, status, search } = req.query;

      const where = { tenant_id };

      if (type) {
        if (!['goods', 'service'].includes(type)) {
          return res.status(400).json({
            success: false,
            message: 'Invalid category type'
          });
        }

        where.type = type;
      }

      if (status) where.status = status;

      if (search) {
        where.name = {
          [Op.like]: `%${search}%`
        };
      }

      const rows = await ItemCategory.findAll({
        where,
        order: [['name', 'ASC']]
      });

      return res.json({
        success: true,
        data: rows
      });

    } catch (error) {
      console.error('Get categories:', error);

      return res.status(500).json({
        success: false,
        message: 'Failed to fetch categories'
      });
    }
  },

  // GET CATEGORY BY ID
  getById: async (req, res) => {
    try {
      const category = await ItemCategory.findOne({
        where: {
          id: req.params.id,
          tenant_id: getTenantId(req)
        }
      });

      if (!category) {
        return res.status(404).json({
          success: false,
          message: 'Category not found'
        });
      }

      return res.json({
        success: true,
        data: category
      });

    } catch (error) {
      console.error('Get category:', error);

      return res.status(500).json({
        success: false,
        message: 'Failed to fetch category'
      });
    }
  },

  // UPDATE CATEGORY
  update: async (req, res) => {
    try {
      const category = await ItemCategory.findOne({
        where: {
          id: req.params.id,
          tenant_id: getTenantId(req)
        }
      });

      if (!category) {
        return res.status(404).json({
          success: false,
          message: 'Category not found'
        });
      }

      const updates = {};

      ['name', 'description', 'status'].forEach(key => {
        if (req.body[key] !== undefined) {
          updates[key] = req.body[key];
        }
      });

      if (req.body.type !== undefined) {
        if (!['goods', 'service'].includes(req.body.type)) {
          return res.status(400).json({
            success: false,
            message: 'Invalid category type'
          });
        }

        updates.type = req.body.type;
      }

      if (updates.name !== undefined) {
        updates.name = String(updates.name).trim();

        if (!updates.name) {
          return res.status(400).json({
            success: false,
            message: 'Category name is required'
          });
        }
      }

      const nextType = updates.type || category.type;

      if (updates.name !== undefined || updates.type !== undefined) {
        const duplicate = await ItemCategory.findOne({
          where: {
            tenant_id: getTenantId(req),
            type: nextType,
            name: updates.name || category.name,
            id: { [Op.ne]: category.id }
          }
        });

        if (duplicate) {
          return res.status(409).json({
            success: false,
            message: 'Category already exists'
          });
        }
      }

      updates.updated_by = getUserId(req);

      await category.update(updates);

      return res.json({
        success: true,
        message: 'Category updated successfully',
        data: category
      });

    } catch (error) {
      console.error('Update category:', error);

      return res.status(500).json({
        success: false,
        message: 'Failed to update category'
      });
    }
  },

  // DELETE CATEGORY
  remove: async (req, res) => {
    try {
      const tenant_id = getTenantId(req);

      const category = await ItemCategory.findOne({
        where: {
          id: req.params.id,
          tenant_id
        }
      });

      if (!category) {
        return res.status(404).json({
          success: false,
          message: 'Category not found'
        });
      }

      const linkedCount = await Item.count({
        where: {
          tenant_id,
          type: category.type,
          category: category.name
        }
      });

      if (linkedCount > 0) {
        return res.status(409).json({
          success: false,
          message: `This category is used by ${linkedCount} item(s). Move or delete those items first.`
        });
      }

      await category.destroy();

      return res.json({
        success: true,
        message: 'Category deleted successfully'
      });

    } catch (error) {
      console.error('Delete category:', error);

      return res.status(500).json({
        success: false,
        message: 'Failed to delete category'
      });
    }
  }
};

module.exports = itemCategoryController;