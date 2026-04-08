// src/routes/banners.js

const express = require('express');
const router  = express.Router();
const fs      = require('fs');
const path    = require('path');
const prisma  = require('../lib/prisma');
const { protect, authorize }               = require('../middleware/auth');
const { upload, setBannerUpload }          = require('../middleware/imageUpload');

// ── POST /api/banners (Admin/HR — create banner with image upload) ─────────────
router.post(
  '/',
  protect,
  authorize('admin', 'hr'),
  setBannerUpload,
  upload.single('image'),
  async (req, res) => {
    try {
      const {
        title, description, linkUrl, type,
        targetRoles, priority, startsAt, expiresAt,
      } = req.body;

      if (!title) return res.status(400).json({ message: 'Banner title is required' });
      if (!req.file) return res.status(400).json({ message: 'Banner image is required' });

      // targetRoles comes as comma-separated string or JSON array
      let roles = [];
      if (targetRoles) {
        try {
          roles = typeof targetRoles === 'string'
            ? JSON.parse(targetRoles)
            : targetRoles;
        } catch {
          roles = targetRoles.split(',').map((r) => r.trim());
        }
      } else {
        roles = ['student']; // default: show to students
      }

      const banner = await prisma.banner.create({
        data: {
          title,
          description: description || null,
          imageUrl:    `/uploads/banners/${req.file.filename}`,
          linkUrl:     linkUrl     || null,
          type:        type        || 'general',
          targetRoles: roles,
          priority:    priority ? parseInt(priority) : 0,
          startsAt:    startsAt  ? new Date(startsAt)  : null,
          expiresAt:   expiresAt ? new Date(expiresAt) : null,
          status:      'active',
          createdById: req.user.id,
        },
        include: { createdBy: { select: { name: true, role: true } } },
      });

      res.status(201).json({ message: 'Banner created successfully', banner });
    } catch (err) {
      if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      res.status(500).json({ message: err.message });
    }
  }
);

// ── GET /api/banners (Student: active banners targeted at them) ───────────────
// Admin/HR: all banners
router.get('/', protect, async (req, res) => {
  try {
    const now = new Date();

    if (req.user.role === 'student') {
      // Students only see active + targeted + within schedule
      const banners = await prisma.banner.findMany({
        where: {
          status:      'active',
          targetRoles: { has: 'student' },
          OR: [
            { startsAt: null },
            { startsAt: { lte: now } },
          ],
          AND: [
            {
              OR: [
                { expiresAt: null },
                { expiresAt: { gte: now } },
              ],
            },
          ],
        },
        orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
        select: {
          id:          true,
          title:       true,
          description: true,
          imageUrl:    true,
          linkUrl:     true,
          type:        true,
          priority:    true,
          startsAt:    true,
          expiresAt:   true,
        },
      });

      // Auto-increment view count in background
      const ids = banners.map((b) => b.id);
      prisma.banner
        .updateMany({ where: { id: { in: ids } }, data: { viewCount: { increment: 1 } } })
        .catch(() => {});

      return res.json(banners);
    }

    // Admin/HR see all banners with full detail
    const { status, type } = req.query;
    const where = {};
    if (status) where.status = status;
    if (type)   where.type   = type;

    const banners = await prisma.banner.findMany({
      where,
      include: { createdBy: { select: { name: true, role: true } } },
      orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
    });

    res.json(banners);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── GET /api/banners/:id ──────────────────────────────────────────────────────
router.get('/:id', protect, async (req, res) => {
  try {
    const banner = await prisma.banner.findUnique({
      where:   { id: req.params.id },
      include: { createdBy: { select: { name: true, role: true } } },
    });
    if (!banner) return res.status(404).json({ message: 'Banner not found' });
    res.json(banner);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── PUT /api/banners/:id (Admin/HR — update without image) ────────────────────
router.put('/:id', protect, authorize('admin', 'hr'), async (req, res) => {
  try {
    const {
      title, description, linkUrl, type,
      targetRoles, priority, startsAt, expiresAt, status,
    } = req.body;

    let roles;
    if (targetRoles) {
      try {
        roles = typeof targetRoles === 'string' ? JSON.parse(targetRoles) : targetRoles;
      } catch {
        roles = targetRoles.split(',').map((r) => r.trim());
      }
    }

    const banner = await prisma.banner.update({
      where: { id: req.params.id },
      data:  {
        ...(title       && { title }),
        ...(description !== undefined && { description }),
        ...(linkUrl     !== undefined && { linkUrl }),
        ...(type        && { type }),
        ...(roles       && { targetRoles: roles }),
        ...(priority    !== undefined && { priority: parseInt(priority) }),
        ...(startsAt    !== undefined && { startsAt:  startsAt  ? new Date(startsAt)  : null }),
        ...(expiresAt   !== undefined && { expiresAt: expiresAt ? new Date(expiresAt) : null }),
        ...(status      && { status }),
      },
      include: { createdBy: { select: { name: true, role: true } } },
    });

    res.json({ message: 'Banner updated', banner });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── PUT /api/banners/:id/image (Replace banner image) ─────────────────────────
router.put(
  '/:id/image',
  protect,
  authorize('admin', 'hr'),
  setBannerUpload,
  upload.single('image'),
  async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ message: 'No image uploaded' });

      // Delete old image
      const existing = await prisma.banner.findUnique({ where: { id: req.params.id } });
      if (existing?.imageUrl) {
        const oldPath = path.join(process.cwd(), existing.imageUrl);
        if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
      }

      const banner = await prisma.banner.update({
        where: { id: req.params.id },
        data:  { imageUrl: `/uploads/banners/${req.file.filename}` },
      });

      res.json({ message: 'Banner image updated', banner });
    } catch (err) {
      if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      res.status(500).json({ message: err.message });
    }
  }
);

// ── POST /api/banners/:id/click (Track click) ─────────────────────────────────
router.post('/:id/click', protect, async (req, res) => {
  try {
    await prisma.banner.update({
      where: { id: req.params.id },
      data:  { clickCount: { increment: 1 } },
    });
    res.json({ message: 'Click tracked' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── DELETE /api/banners/:id (Admin only) ──────────────────────────────────────
router.delete('/:id', protect, authorize('admin'), async (req, res) => {
  try {
    const banner = await prisma.banner.findUnique({ where: { id: req.params.id } });

    // Delete image file
    if (banner?.imageUrl) {
      const filePath = path.join(process.cwd(), banner.imageUrl);
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    }

    await prisma.banner.delete({ where: { id: req.params.id } });
    res.json({ message: 'Banner deleted' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
