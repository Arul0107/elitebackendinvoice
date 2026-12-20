const { Op } = require("sequelize");
const Item = require("../models/Item");
const ItemCategory = require("../models/ItemCategory");

// Convert frontend camelCase fields to backend snake_case
const normalizePayload = (data = {}) => {
  const aliases = {
    sellingPrice: "selling_price",
    costPrice: "cost_price",
    taxRate: "tax_rate",
    hsnCode: "hsn_code",
    sacCode: "sac_code",
    serviceCode: "service_code",
    reorderLevel: "reorder_level",
    deliveryTime: "delivery_time",
    requiresApproval: "requires_approval",
  };

  const result = { ...data };

  Object.entries(aliases).forEach(([camel, snake]) => {
    if (result[camel] !== undefined && result[snake] === undefined) {
      result[snake] = result[camel];
    }
    delete result[camel];
  });

  return result;
};

const allowedFields = [
  "type",
  "name",
  "sku",
  "service_code",
  "barcode",
  "category",
  "brand",
  "unit",
  "uqc",
  "selling_price",
  "cost_price",
  "mrp",
  "tax_rate",
  "hsn_code",
  "sac_code",
  "stock",
  "reorder_level",
  "weight",
  "dimensions",
  "duration",
  "delivery_time",
  "requires_approval",
  "description",
  "status",
  "favorite",
  "rack",
  "rack_number",
];

const filterAllowedFields = (data) => {
  const filtered = {};

  allowedFields.forEach((field) => {
    if (data[field] !== undefined) {
      filtered[field] = data[field];
    }
  });

  return filtered;
};

const getTenantId = (req) => req.user?.tenant_id;

// Validate category for tenant and item type
const validateCategory = async (category, type, tenantId) => {
  if (!category) return true;

  const categoryRecord = await ItemCategory.findOne({
    where: {
      tenant_id: tenantId,
      type,
      name: category,
      status: "active",
    },
  });

  return !!categoryRecord;
};

// GET ALL ITEMS
const getAll = async (req, res) => {
  try {
    const tenantId = getTenantId(req);

    if (!tenantId) {
      return res.status(401).json({
        success: false,
        message: "Tenant not found",
      });
    }

    const {
      type,
      status,
      category,
      search,
      page = 1,
      limit = 100,
    } = req.query;

    const where = {
      tenant_id: tenantId,
    };

    if (type) where.type = type;
    if (status) where.status = status;
    if (category) where.category = category;

    if (search) {
      where[Op.or] = [
        { name: { [Op.like]: `%${search}%` } },
        { sku: { [Op.like]: `%${search}%` } },
        { service_code: { [Op.like]: `%${search}%` } },
        { barcode: { [Op.like]: `%${search}%` } },
      ];
    }

    const pageNumber = Math.max(parseInt(page, 10) || 1, 1);
    const limitNumber = Math.min(
      Math.max(parseInt(limit, 10) || 100, 1),
      500
    );

    const offset = (pageNumber - 1) * limitNumber;

    const { count, rows } = await Item.findAndCountAll({
      where,
      order: [["createdAt", "DESC"]],
      limit: limitNumber,
      offset,
    });

    return res.status(200).json({
      success: true,
      items: rows,
      total: count,
      page: pageNumber,
      limit: limitNumber,
      totalPages: Math.ceil(count / limitNumber),
    });
  } catch (error) {
    console.error("Get items error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch items",
      error: error.message,
    });
  }
};

// GET ITEM STATISTICS
const getStats = async (req, res) => {
  try {
    const tenantId = getTenantId(req);

    if (!tenantId) {
      return res.status(401).json({
        success: false,
        message: "Tenant not found",
      });
    }

    const [total, goods, services, active, inactive] = await Promise.all([
      Item.count({ where: { tenant_id: tenantId } }),
      Item.count({
        where: { tenant_id: tenantId, type: "goods" },
      }),
      Item.count({
        where: { tenant_id: tenantId, type: "service" },
      }),
      Item.count({
        where: { tenant_id: tenantId, status: "active" },
      }),
      Item.count({
        where: { tenant_id: tenantId, status: "inactive" },
      }),
    ]);

    return res.status(200).json({
      success: true,
      stats: {
        total,
        goods,
        services,
        active,
        inactive,
      },
    });
  } catch (error) {
    console.error("Get item stats error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch item statistics",
      error: error.message,
    });
  }
};

// GET SINGLE ITEM
const getById = async (req, res) => {
  try {
    const tenantId = getTenantId(req);

    const item = await Item.findOne({
      where: {
        id: req.params.id,
        tenant_id: tenantId,
      },
    });

    if (!item) {
      return res.status(404).json({
        success: false,
        message: "Item not found",
      });
    }

    return res.status(200).json({
      success: true,
      item,
    });
  } catch (error) {
    console.error("Get item error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch item",
      error: error.message,
    });
  }
};

// CREATE ITEM
const create = async (req, res) => {
  try {
    const tenantId = getTenantId(req);

    if (!tenantId) {
      return res.status(401).json({
        success: false,
        message: "Tenant not found",
      });
    }

    const payload = normalizePayload(req.body);
    const data = filterAllowedFields(payload);

    if (!data.name || !data.name.trim()) {
      return res.status(400).json({
        success: false,
        message: "Item name is required",
      });
    }

    if (!["goods", "service"].includes(data.type)) {
      return res.status(400).json({
        success: false,
        message: "Item type must be goods or service",
      });
    }

    if (data.category) {
      const validCategory = await validateCategory(
        data.category,
        data.type,
        tenantId
      );

      if (!validCategory) {
        return res.status(400).json({
          success: false,
          message: "Invalid or inactive category",
        });
      }
    }

    const item = await Item.create({
      ...data,
      tenant_id: tenantId,
      created_by: req.user.id,
      updated_by: req.user.id,
    });

    return res.status(201).json({
      success: true,
      message: "Item created successfully",
      item,
    });
  } catch (error) {
    console.error("Create item error:", error);

    if (error.name === "SequelizeUniqueConstraintError") {
      return res.status(409).json({
        success: false,
        message: "An item with the same unique value already exists",
      });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to create item",
      error: error.message,
    });
  }
};

// BULK CREATE: category (existing OR new) + many services/goods in ONE save
const bulkCreate = async (req, res) => {
  try {
    const tenantId = getTenantId(req);

    if (!tenantId) {
      return res.status(401).json({
        success: false,
        message: "Tenant not found",
      });
    }

    const {
      type = "service",
      category,
      categoryDescription = "",
      items,
    } = req.body;

    const common = normalizePayload(req.body); // shared: taxRate, sacCode, unit...
    const categoryName = String(category || "").trim();
    const userId = req.user?.user_id || req.user?.id || null;

    if (!["goods", "service"].includes(type)) {
      return res.status(400).json({
        success: false,
        message: "Item type must be goods or service",
      });
    }

    if (!categoryName) {
      return res.status(400).json({
        success: false,
        message: "Category name is required",
      });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Add at least one item",
      });
    }

    if (items.length > 100) {
      return res.status(400).json({
        success: false,
        message: "Maximum 100 items at a time",
      });
    }

    const rows = [];

    for (let i = 0; i < items.length; i++) {
      const row = filterAllowedFields(normalizePayload(items[i]));

      if (!row.name || !String(row.name).trim()) {
        return res.status(400).json({
          success: false,
          message: `Row ${i + 1}: name is required`,
        });
      }

      const price = Number(row.selling_price);

      if (!Number.isFinite(price) || price < 0) {
        return res.status(400).json({
          success: false,
          message: `Row ${i + 1}: enter a valid price`,
        });
      }

      rows.push({
        unit: common.unit || "project",
        uqc: common.uqc || "PRJ",
        tax_rate: common.tax_rate ?? 18,
        sac_code: common.sac_code,
        status: "active",
        ...row,
        name: String(row.name).trim(),
        selling_price: price,
        type,
        category: categoryName,
        tenant_id: tenantId,
        created_by: userId,
        updated_by: userId,
      });
    }

    // Everything in ONE transaction: category + all items
    const result = await Item.sequelize.transaction(async (t) => {
      let categoryRecord = await ItemCategory.findOne({
        where: { tenant_id: tenantId, type, name: categoryName },
        transaction: t,
      });

      let categoryCreated = false;

      if (!categoryRecord) {
        categoryRecord = await ItemCategory.create(
          {
            tenant_id: tenantId,
            type,
            name: categoryName,
            description: String(categoryDescription || "").trim(),
            status: "active",
            created_by: userId,
            updated_by: userId,
          },
          { transaction: t }
        );
        categoryCreated = true;
      } else if (categoryRecord.status !== "active") {
        await categoryRecord.update(
          { status: "active", updated_by: userId },
          { transaction: t }
        );
      }

      const created = await Item.bulkCreate(rows, { transaction: t });

      return { created, categoryRecord, categoryCreated };
    });

    return res.status(201).json({
      success: true,
      message: `${result.created.length} items created in "${categoryName}"`,
      category: result.categoryRecord,
      categoryCreated: result.categoryCreated,
      items: result.created,
    });
  } catch (error) {
    console.error("Bulk create error:", error);

    if (error.name === "SequelizeUniqueConstraintError") {
      return res.status(409).json({
        success: false,
        message: "An item with the same unique value already exists",
      });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to create items",
      error: error.message,
    });
  }
};

// UPDATE ITEM
const update = async (req, res) => {
  try {
    const tenantId = getTenantId(req);

    const item = await Item.findOne({
      where: {
        id: req.params.id,
        tenant_id: tenantId,
      },
    });

    if (!item) {
      return res.status(404).json({
        success: false,
        message: "Item not found",
      });
    }

    const payload = normalizePayload(req.body);
    const data = filterAllowedFields(payload);

    const updatedType = data.type || item.type;

    if (!["goods", "service"].includes(updatedType)) {
      return res.status(400).json({
        success: false,
        message: "Invalid item type",
      });
    }

    if (data.category) {
      const validCategory = await validateCategory(
        data.category,
        updatedType,
        tenantId
      );

      if (!validCategory) {
        return res.status(400).json({
          success: false,
          message: "Invalid or inactive category",
        });
      }
    }

    await item.update({
      ...data,
      updated_by: req.user.id,
    });

    return res.status(200).json({
      success: true,
      message: "Item updated successfully",
      item,
    });
  } catch (error) {
    console.error("Update item error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update item",
      error: error.message,
    });
  }
};

// DELETE ITEM
const deleteItem = async (req, res) => {
  try {
    const tenantId = getTenantId(req);

    const item = await Item.findOne({
      where: {
        id: req.params.id,
        tenant_id: tenantId,
      },
    });

    if (!item) {
      return res.status(404).json({
        success: false,
        message: "Item not found",
      });
    }

    await item.destroy();

    return res.status(200).json({
      success: true,
      message: "Item deleted successfully",
    });
  } catch (error) {
    console.error("Delete item error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to delete item",
      error: error.message,
    });
  }
};

// UPDATE STOCK
const updateStock = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { stock, operation } = req.body;

    const item = await Item.findOne({
      where: {
        id: req.params.id,
        tenant_id: tenantId,
      },
    });

    if (!item) {
      return res.status(404).json({
        success: false,
        message: "Item not found",
      });
    }

    if (item.type !== "goods") {
      return res.status(400).json({
        success: false,
        message: "Stock can only be updated for goods",
      });
    }

    const quantity = Number(stock);

    if (!Number.isFinite(quantity) || quantity < 0) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid stock quantity",
      });
    }

    let newStock;

    if (operation === "add") {
      newStock = Number(item.stock || 0) + quantity;
    } else if (operation === "subtract") {
      newStock = Number(item.stock || 0) - quantity;

      if (newStock < 0) {
        return res.status(400).json({
          success: false,
          message: "Insufficient stock",
        });
      }
    } else {
      newStock = quantity;
    }

    await item.update({
      stock: newStock,
      updated_by: req.user.id,
    });

    return res.status(200).json({
      success: true,
      message: "Stock updated successfully",
      item,
    });
  } catch (error) {
    console.error("Update stock error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update stock",
      error: error.message,
    });
  }
};

// IMPORTANT: Export every route handler
module.exports = {
  getAll,
  getStats,
  getById,
  create,
  bulkCreate,
  update,
  delete: deleteItem,
  updateStock,
};