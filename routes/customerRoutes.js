const express = require('express');
const router = express.Router();
const customerController = require('../controllers/customerController');
const { protect } = require('../middleware/auth');

// Real authentication: tenant_id is taken from the logged-in user's token.
// The hardcoded devAuth has been removed.
router.use(protect);

// Customer CRUD Routes
router.get('/', customerController.getAll);                          // GET    /api/customers
router.get('/stats', customerController.getStats);                   // GET    /api/customers/stats
router.get('/:id', customerController.getById);                      // GET    /api/customers/:id
router.post('/', customerController.create);                         // POST   /api/customers
router.put('/:id', customerController.update);                       // PUT    /api/customers/:id
router.patch('/:id/favorite', customerController.toggleFavorite);    // PATCH  /api/customers/:id/favorite
router.delete('/:id', customerController.delete);                    // DELETE /api/customers/:id

module.exports = router;