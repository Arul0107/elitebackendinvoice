const express = require('express');
const router = express.Router();
const { getProfile, updateProfile } = require('../controllers/profileController');
const { protect } = require('../middleware/auth'); // use the same auth middleware your other routes use

router.get('/', protect, getProfile);
router.put('/', protect, updateProfile);

module.exports = router;