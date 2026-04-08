// src/routes/auth.js

const express = require('express');
const router  = express.Router();
const bcrypt  = require('bcryptjs');
const jwt     = require('jsonwebtoken');
const prisma  = require('../lib/prisma');
const { protect, authorize } = require('../middleware/auth');

const generateToken = (id) =>
  jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '7d' });

// ── POST /api/auth/login ──────────────────────────────────────────────────────
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password)
      return res.status(400).json({ message: 'Email and password are required' });

    const user = await prisma.user.findUnique({
      where: { email },
      include: {
        student:   { select: { branch: true, cgpa: true } },
        hrProfile: { select: { company: true } },
      },
    });

    if (!user || !(await bcrypt.compare(password, user.password)))
      return res.status(401).json({ message: 'Invalid credentials' });

    res.json({
      token: generateToken(user.id),
      user: {
        id:      user.id,
        name:    user.name,
        email:   user.email,
        role:    user.role,
        branch:  user.student?.branch  || null,
        company: user.hrProfile?.company || null,
      },
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── GET /api/auth/me ──────────────────────────────────────────────────────────
router.get('/me', protect, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: {
        id:        true,
        name:      true,
        email:     true,
        role:      true,
        createdAt: true,
        student: {
          include: {
            education: true,
            skills:    true,
          },
        },
        hrProfile: true,
      },
    });
    res.json(user);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── POST /api/auth/create-student ─────────────────────────────────────────────
router.post('/create-student', protect, authorize('admin'), async (req, res) => {
  try {
    const {
      name, email, password,
      dob, gender, parentName, category,
      studentMobile, parentMobile,
      permanentAddress, currentAddress,
      tenth, twelfth,
      course, branch, admissionType, admissionDate, session,
    } = req.body;

    if (!name || !email || !password)
      return res.status(400).json({ message: 'name, email and password are required' });

    const exists = await prisma.user.findUnique({ where: { email } });
    if (exists) return res.status(400).json({ message: 'Email already registered' });

    const hashed = await bcrypt.hash(password, 10);

    // Use transaction: create User + Student + Education atomically
    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name, email, password: hashed, role: 'student',
          student: {
            create: {
              dob, gender, parentName, category,
              studentMobile, parentMobile,
              permanentAddress, currentAddress,
              course, branch, admissionType, admissionDate, session,
              education: {
                create: [
                  ...(tenth  ? [{ type: 'tenth',   ...tenth  }] : []),
                  ...(twelfth ? [{ type: 'twelfth', ...twelfth }] : []),
                ],
              },
            },
          },
        },
        include: { student: { include: { education: true } } },
      });
      return user;
    });

    const { password: _, ...safeUser } = result;
    res.status(201).json({ message: 'Student created successfully', student: safeUser });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── POST /api/auth/create-hr ──────────────────────────────────────────────────
router.post('/create-hr', protect, authorize('admin'), async (req, res) => {
  try {
    const { name, email, password, company, designation, department, phone } = req.body;

    if (!name || !email || !password)
      return res.status(400).json({ message: 'name, email and password are required' });

    const exists = await prisma.user.findUnique({ where: { email } });
    if (exists) return res.status(400).json({ message: 'Email already registered' });

    const hashed = await bcrypt.hash(password, 10);

    const user = await prisma.user.create({
      data: {
        name, email, password: hashed, role: 'hr',
        hrProfile: { create: { company, designation, department, phone } },
      },
      include: { hrProfile: true },
    });

    const { password: _, ...safeUser } = user;
    res.status(201).json({ message: 'HR created successfully', hr: safeUser });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
