// controllers/passwordController.js
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');
const User = require('../models/User');

// Reset token is signed with JWT_SECRET + current password hash:
// it cannot be used as a login token, and it stops working once
// the password changes.
const resetSecret = (user) => process.env.JWT_SECRET + user.password;

const sendResetEmail = async (to, link) => {
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
  });

  await transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to,
    subject: 'Reset your password',
    text: `Reset your password (valid for 1 hour):\n${link}`
  });
};

const forgotPassword = async (req, res) => {
  // Same reply whether or not the email exists
  const reply = {
    success: true,
    message: 'If that email is registered, a reset link has been sent'
  };

  try {
    const user = await User.findOne({ where: { email: req.body.email } });

    if (user && user.is_active) {
      const token = jwt.sign({ id: user.id }, resetSecret(user), { expiresIn: '1h' });
      const link = `${process.env.CLIENT_URL}/reset-password?token=${token}`;
      // Not awaited, so response time does not reveal the account
      sendResetEmail(user.email, link).catch((err) =>
        console.error('Reset email error:', err.message)
      );
    }

    return res.json(reply);
  } catch (error) {
    console.error('Forgot password error:', error);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

const resetPassword = async (req, res) => {
  const invalid = () =>
    res.status(400).json({ success: false, message: 'Invalid or expired token' });

  try {
    const { token, newPassword } = req.body;
    const decoded = jwt.decode(token);
    if (!decoded?.id) return invalid();

    const user = await User.findByPk(decoded.id);
    if (!user || !user.is_active) return invalid();

    try {
      jwt.verify(token, resetSecret(user));
    } catch {
      return invalid();
    }

    user.password = newPassword;
    await user.save();

    return res.json({ success: true, message: 'Password reset successfully' });
  } catch (error) {
    console.error('Reset password error:', error);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

const changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    const user = await User.findByPk(req.user.id);

    if (!user || !(await user.comparePassword(currentPassword))) {
      return res.status(400).json({ success: false, message: 'Current password is incorrect' });
    }

    user.password = newPassword;
    await user.save();

    return res.json({ success: true, message: 'Password changed successfully' });
  } catch (error) {
    console.error('Change password error:', error);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

module.exports = { forgotPassword, resetPassword, changePassword };