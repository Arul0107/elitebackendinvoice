// middleware/auth.js
const jwt = require('jsonwebtoken');
const User = require('../models/User');

const deny = (res, message) => res.status(401).json({ success: false, message });

const protect = async (req, res, next) => {
  const [scheme, token] = (req.headers.authorization || '').split(' ');

  if (scheme !== 'Bearer' || !token) {
    return deny(res, 'Not authorized, no token');
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findByPk(decoded.id, {
      attributes: { exclude: ['password'] }
    });

    if (!user || !user.is_active) {
      return deny(res, 'Not authorized');
    }

    req.user = user;
  } catch (error) {
    console.error('Auth error:', error.message);
    return deny(res, 'Not authorized, token failed');
  }

  return next();
};

const adminOnly = (req, res, next) => {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ success: false, message: 'Admin access required' });
  }
  next();
};

module.exports = { protect, adminOnly };