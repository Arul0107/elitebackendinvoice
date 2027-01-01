// routes/authRoutes.js
const express = require('express');
const { body, validationResult } = require('express-validator');
const rateLimit = require('express-rate-limit');
const { register, login, getMe, logout, getMyOrganization } = require('../controllers/authController');
const { forgotPassword, resetPassword, changePassword } = require('../controllers/passwordController');
const { protect } = require('../middleware/auth');

const router = express.Router();

const limiter = (limit) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many attempts. Try again after 15 minutes.' }
  });

const validate = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      message: errors.array()[0].msg,
      errors: errors.array()
    });
  }
  next();
};

const emailRule = body('email').trim().isEmail().withMessage('Please provide a valid email');

const strongPassword = (field) =>
  body(field)
    .isLength({ min: 8 })
    .withMessage('Password must be at least 8 characters')
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/)
    .withMessage('Password must contain uppercase, lowercase and number');

router.post(
  '/register',
  limiter(10),
  [
    body('name').trim().isLength({ min: 2 }).withMessage('Name must be at least 2 characters'),
    emailRule,
    strongPassword('password'),
    body('company').trim().notEmpty().withMessage('Company name is required')
  ],
  validate,
  register
);

router.post(
  '/login',
  limiter(10),
  [emailRule, body('password').notEmpty().withMessage('Password is required')],
  validate,
  login
);

router.post('/forgot-password', limiter(5), [emailRule], validate, forgotPassword);

router.post(
  '/reset-password',
  limiter(10),
  [body('token').notEmpty().withMessage('Token is required'), strongPassword('newPassword')],
  validate,
  resetPassword
);

router.get('/me', protect, getMe);
router.get('/organization', protect, getMyOrganization);
router.post('/logout', protect, logout);
router.put(
  '/change-password',
  protect,
  [body('currentPassword').notEmpty().withMessage('Current password is required'), strongPassword('newPassword')],
  validate,
  changePassword
);

module.exports = router;