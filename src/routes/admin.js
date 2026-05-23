// src/routes/admin.js

const express     = require('express');
const path        = require('path');
const fs          = require('fs');
const imageUpload = require('../middleware/imageUpload');
const router  = express.Router();
const bcrypt  = require('bcryptjs');
const prisma  = require('../lib/prisma');
const { protect, authorize } = require('../middleware/auth');

router.use(protect, authorize('admin', 'hr'));

// ── GET /api/admin/stats ──────────────────────────────────────────────────────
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
      prisma.student.count({ where: { isPlaced: true } }),
      prisma.drive.count({ where: { status: 'Active' } }),
      prisma.application.count({ where: { appliedAt: { gte: today } } }),
      prisma.drive.findMany({ distinct: ['company'], select: { company: true } }),
    ]);

    // Average package from placed students
    const placedWithPackage = await prisma.student.findMany({
      where: { isPlaced: true, placedPackage: { not: null } },
      select: { placedPackage: true },
    });
    const avgPackage = placedWithPackage.length
      ? `₹${(
          placedWithPackage.reduce((sum, s) => sum + (parseFloat(s.placedPackage) || 0), 0) /
          placedWithPackage.length
        ).toFixed(1)} LPA`
      : '₹0 LPA';

    res.json({
      totalStudents,
      activeDrives,
      applicationsToday,
      placedStudents,
      companiesVisited: companiesVisited.length,
      avgPackage,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── GET /api/admin/students ───────────────────────────────────────────────────
router.get('/students', async (req, res) => {
  try {
    const { branch, course, isPlaced, search } = req.query;

    const where = {};
    if (branch)   where.branch   = branch;
    if (course)   where.course   = course;
    if (isPlaced !== undefined) where.isPlaced = isPlaced === 'true';
    if (search) {
      where.user = {
        OR: [
          { name:  { contains: search, mode: 'insensitive' } },
          { email: { contains: search, mode: 'insensitive' } },
        ],
      };
    }

    const students = await prisma.student.findMany({
      where,
      include: {
        user:      { select: { id: true, name: true, email: true, createdAt: true } },
        education: true,
        skills:    true,
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json(students);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── PUT /api/admin/update-student/:id ─────────────────────────────────────────
router.put('/update-student/:id', async (req, res) => {
  try {
    const {
      name, email,
      dob, gender, parentName, category,
      studentMobile, parentMobile,
      permanentAddress, currentAddress,
      course, branch, admissionType, admissionDate, session,
      cgpa, isPlaced, placedCompany, placedPackage,
      skills,
    } = req.body;

    const student = await prisma.student.findUnique({
      where: { id: req.params.id },
      include: { user: true },
    });
    if (!student) return res.status(404).json({ message: 'Student not found' });

    const updated = await prisma.$transaction(async (tx) => {
      // Update user name/email if provided
      if (name || email) {
        await tx.user.update({
          where: { id: student.userId },
          data: { ...(name && { name }), ...(email && { email }) },
        });
      }

      // Replace skills if provided
      if (skills && Array.isArray(skills)) {
        await tx.studentSkill.deleteMany({ where: { studentId: student.id } });
        await tx.studentSkill.createMany({
          data: skills.map((skill) => ({ studentId: student.id, skill })),
          skipDuplicates: true,
        });
      }

      return tx.student.update({
        where: { id: req.params.id },
        data: {
          dob, gender, parentName, category,
          studentMobile, parentMobile,
          permanentAddress, currentAddress,
          course, branch, admissionType, admissionDate, session,
          ...(cgpa !== undefined && { cgpa: parseFloat(cgpa) }),
          ...(isPlaced !== undefined && { isPlaced: Boolean(isPlaced) }),
          placedCompany, placedPackage,
        },
        include: {
          user:      { select: { id: true, name: true, email: true } },
          education: true,
          skills:    true,
        },
      });
    });

    res.json({ message: 'Student updated', student: updated });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── GET /api/admin/hr-list ────────────────────────────────────────────────────
router.get('/hr-list', async (req, res) => {
  try {
    const hrUsers = await prisma.user.findMany({
      where: { role: 'hr' },
      select: {
        id:        true,
        name:      true,
        email:     true,
        createdAt: true,
        hrProfile: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json(hrUsers);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── PUT /api/admin/update-hr/:id ──────────────────────────────────────────────
router.put('/update-hr/:id', async (req, res) => {
  try {
    const { name, designation, phone, department, company } = req.body;

    // req.params.id is the User id
    const user = await prisma.user.findFirst({ where: { id: req.params.id, role: 'hr' } });
    if (!user) return res.status(404).json({ message: 'HR not found' });

    const updated = await prisma.$transaction(async (tx) => {
      if (name) await tx.user.update({ where: { id: req.params.id }, data: { name } });

      return tx.hrProfile.update({
        where: { userId: req.params.id },
        data: { designation, phone, department, company },
        include: { user: { select: { id: true, name: true, email: true } } },
      });
    });

    res.json({ message: 'HR updated', hr: updated });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── GET /api/admin/drives ─────────────────────────────────────────────────────
router.get('/drives', async (req, res) => {
  try {
    const drives = await prisma.drive.findMany({
      include: { branches: true, skills: true },
      orderBy: { createdAt: 'desc' },
    });
    res.json(drives);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── POST /api/admin/drives ────────────────────────────────────────────────────
router.post('/drives', async (req, res) => {
  try {
    const {
      company, role, logo, type, ctc,
      minCGPA, deadline, description, status,
      branches = [], requiredSkills = [],
    } = req.body;

    const drive = await prisma.drive.create({
      data: {
        company, role, logo, type, ctc,
        minCGPA: parseFloat(minCGPA) || 0,
        deadline, description, status,
        createdById: req.user.id,
        branches: { create: branches.map((branch) => ({ branch })) },
        skills:   { create: requiredSkills.map((skill)  => ({ skill  })) },
      },
      include: { branches: true, skills: true },
    });

    res.status(201).json({ message: 'Drive created', drive });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── PUT /api/admin/drives/:id ─────────────────────────────────────────────────
router.put('/drives/:id', async (req, res) => {
  try {
    const {
      company, role, logo, type, ctc,
      minCGPA, deadline, description, status,
      branches, requiredSkills,
    } = req.body;

    const drive = await prisma.$transaction(async (tx) => {
      if (branches) {
        await tx.drivesBranch.deleteMany({ where: { driveId: req.params.id } });
        await tx.drivesBranch.createMany({
          data: branches.map((branch) => ({ driveId: req.params.id, branch })),
          skipDuplicates: true,
        });
      }
      if (requiredSkills) {
        await tx.driveSkill.deleteMany({ where: { driveId: req.params.id } });
        await tx.driveSkill.createMany({
          data: requiredSkills.map((skill) => ({ driveId: req.params.id, skill })),
          skipDuplicates: true,
        });
      }
      return tx.drive.update({
        where: { id: req.params.id },
        data: {
          company, role, logo, type, ctc,
          ...(minCGPA !== undefined && { minCGPA: parseFloat(minCGPA) }),
          deadline, description, status,
        },
        include: { branches: true, skills: true },
      });
    });

    res.json({ message: 'Drive updated', drive });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── DELETE /api/admin/drives/:id ──────────────────────────────────────────────
router.delete('/drives/:id', async (req, res) => {
  try {
    await prisma.drive.delete({ where: { id: req.params.id } });
    res.json({ message: 'Drive deleted' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── GET /api/admin/companies ──────────────────────────────────────────────────
router.get('/companies', async (req, res) => {
  try {

    // HR can see only own company
    if (req.user.role === 'hr') {

      const hrProfile = await prisma.hrProfile.findUnique({
        where: {
          userId: req.user.id,
        },
      });

      if (!hrProfile) {
        return res.status(404).json({
          message: 'HR profile not found',
        });
      }

      const companies = await prisma.company.findMany({
        where: {
          name: hrProfile.company,
        },

        orderBy: {
          name: 'asc',
        },
      });

      return res.json(companies);
    }

    // Admin can see all companies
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

// ── POST /api/admin/companies (with logo image upload) ───────────────────────
router.post(
  '/companies',
  (req, res, next) => { req.uploadType = 'logo'; next(); },
  imageUpload.upload.single('logo'),
  async (req, res) => {
    try {
      const {
        name, logo, industry, location,
        website, description, contactName, contactEmail, contactPhone,
      } = req.body;

      if (!name) return res.status(400).json({ message: 'Company name is required' });

      const company = await prisma.company.create({
        data: {
          name,
          logo:    logo    || '🏢',
          logoUrl: req.file ? `/uploads/logos/${req.file.filename}` : null,
          industry, location, website, description,
          contactName, contactEmail, contactPhone,
        },
      });

      res.status(201).json({ message: 'Company added', company });
    } catch (err) {
      res.status(500).json({ message: err.message });
    }
  }
);

// ── PUT /api/admin/companies/:id/logo ────────────────────────────────────────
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
          message: 'No logo image uploaded',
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

      // HR can update only own company logo
      if (req.user.role === 'hr') {

        const hrProfile = await prisma.hrProfile.findUnique({
          where: {
            userId: req.user.id,
          },
        });

        if (!hrProfile) {
          return res.status(404).json({
            message: 'HR profile not found',
          });
        }

        if (hrProfile.company !== existing.name) {
          return res.status(403).json({
            message: 'You can only update your own company logo',
          });
        }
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
        message: 'Company logo updated successfully',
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

// ── PUT /api/admin/companies/:id ──────────────────────────────────────────────
router.put('/companies/:id', async (req, res) => {
  try {

    const company = await prisma.company.findUnique({
      where: {
        id: req.params.id,
      },
    });

    if (!company) {
      return res.status(404).json({
        message: 'Company not found',
      });
    }

    // HR can update only own company
    if (req.user.role === 'hr') {

      const hrProfile = await prisma.hrProfile.findUnique({
        where: {
          userId: req.user.id,
        },
      });

      if (!hrProfile) {
        return res.status(404).json({
          message: 'HR profile not found',
        });
      }

      if (hrProfile.company !== company.name) {
        return res.status(403).json({
          message: 'You can only update your own company',
        });
      }
    }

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
      message: 'Company updated',
      company: updatedCompany,
    });

  } catch (err) {
    res.status(500).json({
      message: err.message,
    });
  }
});

// ── GET /api/admin/notifications ──────────────────────────────────────────────
router.get('/notifications', async (req, res) => {
  try {
    const notifications = await prisma.notification.findMany({
      orderBy: { createdAt: 'desc' },
      take:    50,
    });
    res.json(notifications);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── POST /api/admin/notifications ─────────────────────────────────────────────
router.post('/notifications', async (req, res) => {
  try {
    const { title, message, type, forRoles } = req.body;
    const notification = await prisma.notification.create({
      data: { title, message, type, forRoles, createdById: req.user.id },
    });
    res.status(201).json({ message: 'Notification created', notification });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── GET /api/admin/analytics ──────────────────────────────────────────────────
router.get('/analytics', async (req, res) => {
  try {
    const [
      totalStudents,
      placedStudents,
      totalDrives,
      totalJobs,
      totalApplications,
    ] = await Promise.all([
      prisma.student.count(),
      prisma.student.count({ where: { isPlaced: true } }),
      prisma.drive.count(),
      prisma.job.count(),
      prisma.application.count(),
    ]);

    // Placement % by branch — raw SQL for efficiency
    const placementByBranch = await prisma.$queryRaw`
      SELECT
        branch,
        COUNT(*)::int                                      AS total,
        COUNT(*) FILTER (WHERE "isPlaced" = true)::int    AS placed,
        ROUND(
          COUNT(*) FILTER (WHERE "isPlaced" = true) * 100.0 / NULLIF(COUNT(*), 0), 1
        )                                                  AS percentage
      FROM students
      WHERE branch IS NOT NULL
      GROUP BY branch
      ORDER BY total DESC
    `;

    // Applications by status
    const appByStatus = await prisma.application.groupBy({
      by:      ['status'],
      _count:  { id: true },
    });

    // Monthly applications (last 6 months)
    const monthlyApplications = await prisma.$queryRaw`
      SELECT
        DATE_TRUNC('month', "appliedAt") AS month,
        COUNT(*)::int                    AS count
      FROM applications
      WHERE "appliedAt" >= NOW() - INTERVAL '6 months'
      GROUP BY month
      ORDER BY month ASC
    `;

    // Top hiring companies
    const topCompanies = await prisma.$queryRaw`
      SELECT
        j.company,
        COUNT(a.id)::int AS applications,
        COUNT(a.id) FILTER (WHERE a.status = 'Selected')::int AS selected
      FROM jobs j
      LEFT JOIN applications a ON a."jobId" = j.id
      GROUP BY j.company
      ORDER BY applications DESC
      LIMIT 10
    `;

    res.json({
      overview: { totalStudents, placedStudents, totalDrives, totalJobs, totalApplications },
      placementByBranch,
      applicationsByStatus: appByStatus.map((s) => ({ status: s.status, count: s._count.id })),
      monthlyApplications,
      topCompanies,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
