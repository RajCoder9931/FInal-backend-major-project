// src/server.js

require('dotenv').config();
const express = require('express');
const cors    = require('cors');
const path    = require('path');
const prisma  = require('./lib/prisma');

const app = express();

// ── Middleware ────────────────────────────────────────────────────────────────
app.use(cors());
app.use(express.json());

// Serve all uploaded files (resumes, logos, banners)
app.use('/uploads', express.static(path.join(process.cwd(), process.env.UPLOAD_DIR || 'uploads')));

// ── Routes ────────────────────────────────────────────────────────────────────
app.use('/api/auth',              require('./routes/auth'));
app.use('/api/admin',             require('./routes/admin'));
app.use('/api/jobs',              require('./routes/jobs'));
app.use('/api/applications',      require('./routes/applications'));
app.use('/api/events',            require('./routes/events'));
app.use('/api/resume',            require('./routes/resume'));
app.use('/api/departments',       require('./routes/departments'));
app.use('/api/banners',           require('./routes/banners'));
app.use('/api/student-analytics', require('./routes/studentAnalytics'));

// ── Health check ──────────────────────────────────────────────────────────────
app.get('/', async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ message: 'Placemate API v2 running ✅', db: 'PostgreSQL connected ✅' });
  } catch {
    res.status(500).json({ message: 'Placemate API running ✅', db: '❌ DB connection failed' });
  }
});

// ── 404 handler ───────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({ message: `Route ${req.method} ${req.path} not found` });
});

// ── Global error handler ──────────────────────────────────────────────────────
app.use((err, req, res, next) => {
  console.error(err.stack);
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ message: 'File too large. Max size: Resume=5MB, Images=3MB' });
  }
  res.status(500).json({ message: err.message || 'Internal server error' });
});

// ── Start ─────────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`🚀 Server: http://localhost:${PORT}`);
  console.log(`📊 Prisma Studio: npm run db:studio`);
  console.log(`📁 Files served at: /uploads/`);
});

process.on('SIGINT', async () => {
  await prisma.$disconnect();
  process.exit(0);
});
