const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const path = require('path');
require('dotenv').config();

const sequelize = require('./config/database');
const { errorHandler, notFound } = require('./middleware/error');

// Import models before routes
require('./models');
require('./models/Expense'); // makes sure the expenses table is registered for sync

// Import routes
const authRoutes = require('./routes/authRoutes');
const tenantRoutes = require('./routes/tenantRoutes');
const invoiceRoutes = require('./routes/invoiceRoutes');
const templateRoutes = require('./routes/templateRoutes');
const itemRoutes = require('./routes/itemRoutes');
const itemCategoryRoutes = require('./routes/itemCategoryRoutes');
const profileRoutes = require('./routes/profileRoutes');
const expenseRoutes = require('./routes/expenseRoutes');

// Short PDF link controller (public, no login)
const { openShortPdf } = require('./controllers/invoiceShareController');

const app = express();

// --------------------------------------------------
// CORS: allow several frontends (local + deployed)
// FRONTEND_URL can hold many URLs separated by commas, e.g.
//   FRONTEND_URL=https://billflowdemo.netlify.app,http://localhost:5173
// --------------------------------------------------
const normalizeOrigin = (value) => String(value || '').trim().replace(/\/+$/, '');

const allowedOrigins = [
  ...String(process.env.FRONTEND_URL || '').split(','),
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'https://elitescaninvoice.netlify.app'
]
  .map(normalizeOrigin)
  .filter(Boolean);
/*  */
const corsOptions = {
  origin: (origin, callback) => {
    // no origin = direct link in browser / WhatsApp / Postman -> allow
    if (!origin) return callback(null, true);

    if (allowedOrigins.includes(normalizeOrigin(origin))) {
      return callback(null, true);
    }

    console.warn(`CORS blocked origin: ${origin}`);
    return callback(null, false);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  exposedHeaders: ['Content-Disposition'],
  optionsSuccessStatus: 200
};

// Middleware
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors(corsOptions));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use(morgan('dev'));

// Serve static files from uploads directory
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// --------------------------------------------------
// SHORT PDF LINK (public) -> https://yourdomain.com/p/a3f9c21b
// Must stay above the notFound handler.
// --------------------------------------------------
app.get('/p/:code', openShortPdf);

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/tenants', tenantRoutes);
app.use('/api/invoices', invoiceRoutes);
app.use('/api/expenses', expenseRoutes);
app.use('/api/templates', templateRoutes);
app.use('/api/items', itemRoutes);
app.use('/api/item-categories', itemCategoryRoutes);
app.use('/api/customers', require('./routes/customerRoutes'));
app.use('/api/profile', profileRoutes);

// Health check
app.get('/health', (req, res) => {
  res.json({
    status: 'OK',
    timestamp: new Date().toISOString(),
    database: process.env.DB_DIALECT || 'mysql',
    storage: process.env.DB_HOST || 'localhost'
  });
});

// Error handling (must stay after all routes)
app.use(notFound);
app.use(errorHandler);

// Database connection and server start
const PORT = process.env.PORT || 5000;

const startServer = async () => {
  try {
    await sequelize.authenticate();

    console.log(
      `✅ Database connected (${process.env.DB_DIALECT || 'mysql'})`
    );

    // Sync models only in development
    if (process.env.NODE_ENV === 'development') {
      try {
        await sequelize.sync();
        console.log('✅ Models synced (no alter)');
      } catch (syncError) {
        console.warn('⚠️ Sync warning:', syncError.message);
        console.log('✅ Server starting anyway - tables already exist');
      }
    }

    app.listen(PORT, () => {
      console.log(`🚀 Server running on port ${PORT}`);
      console.log(`📍 http://localhost:${PORT}`);
      console.log(`🔗 Allowed origins: ${allowedOrigins.join(', ')}`);
    });

  } catch (error) {
    console.error('❌ Database connection error:', error.message);

    // Start server even if database connection fails
    console.log('⚠️ Starting server without database sync...');

    app.listen(PORT, () => {
      console.log(`🚀 Server running on port ${PORT} (without DB sync)`);
    });
  }
};

startServer();

module.exports = app;