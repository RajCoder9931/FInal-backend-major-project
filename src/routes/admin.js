// src/routes/admin.js

const express = require('express');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');

const prisma = require('../lib/prisma');
const { protect, authorize } = require('../middleware/auth');
const imageUpload = require('../middleware/imageUpload');

const router = express.Router();

// Allow ADMIN + HR
router.use(protect, authorize('admin', 'hr'));

// ─────────────────────────────────────────────────────────────────────────────
// GET DASHBOARD STATS
// ─────────────────────────────────────────────────────────────────────────────
router.get('/stats', async (req, res) => {
  try {

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const [
      totalStudents,
      placedStudents,
      activeDrives,
      applicationsToday,
      companiesVisited,
    ] = await Promise.all([
      prisma.student.count(),

      prisma.student.count({
        where: {
          isPlaced: true,
        },
      }),

      prisma.drive.count({
        where: {
          status: 'Active',
        },
      }),

      prisma.application.count({
        where: {
          appliedAt: {
            gte: today,
          },
        },
      }),

      prisma.drive.findMany({
        distinct: ['company'],
        select: {
          company: true,
        },
      }),
    ]);

    const placedWithPackage = await prisma.student.findMany({
      where: {
        isPlaced: true,
        placedPackage: {
          not: null,
        },
      },

      select: {
        placedPackage: true,
      },
    });

    const avgPackage = placedWithPackage.length
      ? `₹${(
          placedWithPackage.reduce(
            (sum, s) => sum + (parseFloat(s.placedPackage) || 0),
            0
          ) / placedWithPackage.length
        ).toFixed(1)} LPA`
      : '₹0 LPA';

    res.json({
      totalStudents,
      placedStudents,
      activeDrives,
      applicationsToday,
      companiesVisited: companiesVisited.length,
      avgPackage,
    });

  } catch (err) {

    res.status(500).json({
      message: err.message,
    });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET ALL STUDENTS
// ─────────────────────────────────────────────────────────────────────────────
router.get('/students', async (req, res) => {
  try {

    const {
      branch,
      course,
      isPlaced,
      search,
    } = req.query;

    const where = {};

    if (branch) {
      where.branch = branch;
    }

    if (course) {
      where.course = course;
    }

    if (isPlaced !== undefined) {
      where.isPlaced = isPlaced === 'true';
    }

    if (search) {

      where.user = {
        OR: [
          {
            name: {
              contains: search,
              mode: 'insensitive',
            },
          },

          {
            email: {
              contains: search,
              mode: 'insensitive',
            },
          },
        ],
      };
    }

    const students = await prisma.student.findMany({
      where,

      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            createdAt: true,
          },
        },

        education: true,
        skills: true,
      },

      orderBy: {
        createdAt: 'desc',
      },
    });

    res.json(students);

  } catch (err) {

    res.status(500).json({
      message: err.message,
    });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET HR LIST
// ─────────────────────────────────────────────────────────────────────────────
router.get('/hr-list', async (req, res) => {
  try {

    // HR can see only own profile
    if (req.user.role === 'hr') {

      const hrUser = await prisma.user.findFirst({
        where: {
          id: req.user.id,
          role: 'hr',
        },

        select: {
          id: true,
          name: true,
          email: true,
          createdAt: true,
          hrProfile: true,
        },
      });

      return res.json(hrUser ? [hrUser] : []);
    }

    // Admin sees all HRs
    const hrUsers = await prisma.user.findMany({
      where: {
        role: 'hr',
      },

      select: {
        id: true,
        name: true,
        email: true,
        createdAt: true,
        hrProfile: true,
      },

      orderBy: {
        createdAt: 'desc',
      },
    });

    res.json(hrUsers);

  } catch (err) {

    res.status(500).json({
      message: err.message,
    });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET DRIVES
// ─────────────────────────────────────────────────────────────────────────────
router.get('/drives', async (req, res) => {
  try {

    let where = {};

    // HR can only see own company drives
    if (req.user.role === 'hr') {

      const hrProfile = await prisma.hrProfile.findUnique({
        where: {
          userId: req.user.id,
        },
      });

      if (hrProfile?.company) {

        where.company = {
          equals: hrProfile.company.trim(),
          mode: 'insensitive',
        };
      }
    }

    const drives = await prisma.drive.findMany({
      where,

      include: {
        branches: true,
        skills: true,
      },

      orderBy: {
        createdAt: 'desc',
      },
    });

    res.json(drives);

  } catch (err) {

    res.status(500).json({
      message: err.message,
    });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET ALL COMPANIES
// ADMIN + HR BOTH CAN SEE ALL COMPANIES
// ─────────────────────────────────────────────────────────────────────────────
router.get('/companies', async (req, res) => {
  try {

    const companies = await prisma.company.findMany({
      orderBy: {
        name: 'asc',
      },
    });

    res.json(companies);

  } catch (err) {

    res.status(500).json({
      message: err.message,
    });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// CREATE COMPANY
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/companies',

  (req, res, next) => {
    req.uploadType = 'logo';
    next();
  },

  imageUpload.upload.single('logo'),

  async (req, res) => {
    try {

      const {
        name,
        logo,
        industry,
        location,
        website,
        description,
        contactName,
        contactEmail,
        contactPhone,
      } = req.body;

      if (!name) {
        return res.status(400).json({
          message: 'Company name is required',
        });
      }

      const existingCompany = await prisma.company.findFirst({
        where: {
          name: {
            equals: name.trim(),
            mode: 'insensitive',
          },
        },
      });

      if (existingCompany) {
        return res.status(400).json({
          message: 'Company already exists',
        });
      }

      const company = await prisma.company.create({
        data: {
          name: name.trim(),

          logo: logo || '🏢',

          logoUrl: req.file
            ? `/uploads/logos/${req.file.filename}`
            : null,

          industry,
          location,
          website,
          description,
          contactName,
          contactEmail,
          contactPhone,
        },
      });

      res.status(201).json({
        message: 'Company created successfully',
        company,
      });

    } catch (err) {

      res.status(500).json({
        message: err.message,
      });
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// UPDATE COMPANY LOGO
// ─────────────────────────────────────────────────────────────────────────────
router.put(
  '/companies/:id/logo',

  (req, res, next) => {
    req.uploadType = 'logo';
    next();
  },

  imageUpload.upload.single('logo'),

  async (req, res) => {
    try {

      if (!req.file) {
        return res.status(400).json({
          message: 'No logo uploaded',
        });
      }

      const existing = await prisma.company.findUnique({
        where: {
          id: req.params.id,
        },
      });

      if (!existing) {
        return res.status(404).json({
          message: 'Company not found',
        });
      }

      // Delete old logo
      if (existing.logoUrl) {

        const oldPath = path.join(
          process.cwd(),
          existing.logoUrl
        );

        if (fs.existsSync(oldPath)) {
          fs.unlinkSync(oldPath);
        }
      }

      const company = await prisma.company.update({
        where: {
          id: req.params.id,
        },

        data: {
          logoUrl: `/uploads/logos/${req.file.filename}`,
        },
      });

      res.json({
        message: 'Logo updated successfully',
        logoUrl: company.logoUrl,
        company,
      });

    } catch (err) {

      res.status(500).json({
        message: err.message,
      });
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// UPDATE COMPANY DETAILS
// ─────────────────────────────────────────────────────────────────────────────
router.put('/companies/:id', async (req, res) => {
  try {

    const {
      name,
      logo,
      industry,
      location,
      website,
      description,
      contactName,
      contactEmail,
      contactPhone,
      status,
    } = req.body;

    const updatedCompany = await prisma.company.update({
      where: {
        id: req.params.id,
      },

      data: {
        name,
        logo,
        industry,
        location,
        website,
        description,
        contactName,
        contactEmail,
        contactPhone,
        status,
      },
    });

    res.json({
      message: 'Company updated successfully',
      company: updatedCompany,
    });

  } catch (err) {

    res.status(500).json({
      message: err.message,
    });
  }
});

module.exports = router;