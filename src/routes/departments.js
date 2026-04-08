// src/routes/departments.js

const express = require('express');
const router  = express.Router();
const prisma  = require('../lib/prisma');
const { protect, authorize } = require('../middleware/auth');

// ── GET /api/departments ──────────────────────────────────────────────────────
// All roles can view departments + courses
router.get('/', protect, async (req, res) => {
  try {
    const { includeInactive } = req.query;

    const departments = await prisma.department.findMany({
      where:   includeInactive === 'true' ? {} : { isActive: true },
      include: {
        courses: {
          where:   includeInactive === 'true' ? {} : { isActive: true },
          orderBy: { name: 'asc' },
        },
        _count: { select: { courses: true } },
      },
      orderBy: { name: 'asc' },
    });

    res.json(departments);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── GET /api/departments/:id ──────────────────────────────────────────────────
router.get('/:id', protect, async (req, res) => {
  try {
    const dept = await prisma.department.findUnique({
      where:   { id: req.params.id },
      include: {
        courses: { orderBy: { name: 'asc' } },
        _count:  { select: { courses: true } },
      },
    });
    if (!dept) return res.status(404).json({ message: 'Department not found' });
    res.json(dept);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── POST /api/departments (Admin only) ────────────────────────────────────────
router.post('/', protect, authorize('admin'), async (req, res) => {
  try {
    const { name, code, description, hodName } = req.body;

    if (!name) return res.status(400).json({ message: 'Department name is required' });

    const dept = await prisma.department.create({
      data: { name, code, description, hodName },
      include: { courses: true },
    });

    res.status(201).json({ message: 'Department created', department: dept });
  } catch (err) {
    if (err.code === 'P2002') {
      return res.status(400).json({ message: 'Department name or code already exists' });
    }
    res.status(500).json({ message: err.message });
  }
});

// ── PUT /api/departments/:id (Admin only) ─────────────────────────────────────
router.put('/:id', protect, authorize('admin'), async (req, res) => {
  try {
    const { name, code, description, hodName, isActive } = req.body;

    const dept = await prisma.department.update({
      where:   { id: req.params.id },
      data:    { name, code, description, hodName, ...(isActive !== undefined && { isActive }) },
      include: { courses: true, _count: { select: { courses: true } } },
    });

    res.json({ message: 'Department updated', department: dept });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── DELETE /api/departments/:id (Admin only) ──────────────────────────────────
router.delete('/:id', protect, authorize('admin'), async (req, res) => {
  try {
    await prisma.department.delete({ where: { id: req.params.id } });
    res.json({ message: 'Department deleted' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ═══════════════════════════════════════════════════════════════
// COURSES (nested under departments)
// ═══════════════════════════════════════════════════════════════

// ── GET /api/departments/courses/all ─────────────────────────────────────────
// Flat list of all courses across all departments
router.get('/courses/all', protect, async (req, res) => {
  try {
    const courses = await prisma.course.findMany({
      where:   { isActive: true },
      include: { department: { select: { id: true, name: true, code: true } } },
      orderBy: [{ department: { name: 'asc' } }, { name: 'asc' }],
    });
    res.json(courses);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── GET /api/departments/:id/courses ─────────────────────────────────────────
// Courses for a specific department
router.get('/:id/courses', protect, async (req, res) => {
  try {
    const courses = await prisma.course.findMany({
      where:   { departmentId: req.params.id, isActive: true },
      include: { department: { select: { name: true, code: true } } },
      orderBy: { name: 'asc' },
    });
    res.json(courses);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── POST /api/departments/:id/courses (Admin only) ────────────────────────────
router.post('/:id/courses', protect, authorize('admin'), async (req, res) => {
  try {
    const { name, code, description, duration, totalSeats } = req.body;

    if (!name) return res.status(400).json({ message: 'Course name is required' });

    // Check department exists
    const dept = await prisma.department.findUnique({ where: { id: req.params.id } });
    if (!dept) return res.status(404).json({ message: 'Department not found' });

    const course = await prisma.course.create({
      data: {
        name, code, description, duration,
        totalSeats:   totalSeats ? parseInt(totalSeats) : null,
        departmentId: req.params.id,
      },
      include: { department: { select: { name: true, code: true } } },
    });

    res.status(201).json({ message: 'Course created', course });
  } catch (err) {
    if (err.code === 'P2002') {
      return res.status(400).json({ message: 'Course already exists in this department' });
    }
    res.status(500).json({ message: err.message });
  }
});

// ── PUT /api/departments/courses/:courseId (Admin only) ───────────────────────
router.put('/courses/:courseId', protect, authorize('admin'), async (req, res) => {
  try {
    const { name, code, description, duration, totalSeats, isActive } = req.body;

    const course = await prisma.course.update({
      where: { id: req.params.courseId },
      data:  {
        name, code, description, duration,
        ...(totalSeats !== undefined && { totalSeats: parseInt(totalSeats) }),
        ...(isActive  !== undefined && { isActive }),
      },
      include: { department: { select: { name: true, code: true } } },
    });

    res.json({ message: 'Course updated', course });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── DELETE /api/departments/courses/:courseId (Admin only) ────────────────────
router.delete('/courses/:courseId', protect, authorize('admin'), async (req, res) => {
  try {
    await prisma.course.delete({ where: { id: req.params.courseId } });
    res.json({ message: 'Course deleted' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
