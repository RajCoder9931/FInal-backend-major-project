// src/routes/profile.js
// ─────────────────────────────────────────────────────────────────────────────
// Self-profile update routes
//
// Student can update: personal info, mobile, address, skills, education
// Student CANNOT update: name, email, course, branch, admissionType,
//                        admissionDate, session, isPlaced, placedCompany (admin only)
//
// HR can update: designation, department, phone, company
// HR CANNOT update: name, email
// ─────────────────────────────────────────────────────────────────────────────

const express = require('express');
const router  = express.Router();
const prisma  = require('../lib/prisma');
const { protect, authorize } = require('../middleware/auth');

// ══════════════════════════════════════════════════════════════════════════════
// GET /api/profile/me
// Any role — get full own profile
// ══════════════════════════════════════════════════════════════════════════════
router.get('/me', protect, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where:  { id: req.user.id },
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
            experiences: true,
            projects:    true,
          },
        },
        hrProfile: true,
      },
    });

    if (!user) return res.status(404).json({ message: 'User not found' });
    res.json(user);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ══════════════════════════════════════════════════════════════════════════════
// PUT /api/profile/student
// Student updates their OWN profile
//
// ALLOWED fields:
//   Personal  : dob, gender, parentName, category
//   Contact   : studentMobile, parentMobile
//   Address   : permanentAddress, currentAddress
//   Academic  : cgpa  (student can update their own CGPA)
//   Skills    : skills[]
//   Education : education[] (10th/12th details)
//
// NOT ALLOWED (admin only):
//   name, email, course, branch, admissionType,
//   admissionDate, session, isPlaced, placedCompany, placedPackage
// ══════════════════════════════════════════════════════════════════════════════
router.put('/student', protect, authorize('student'), async (req, res) => {
  try {
    const studentId = req.user.student?.id;
    if (!studentId) return res.status(400).json({ message: 'Student profile not found' });

    // Explicitly pick ONLY allowed fields — everything else is silently ignored
    const {
      dob, gender, parentName, category,
      studentMobile, parentMobile,
      permanentAddress, currentAddress,
      cgpa,
      skills,
      education,
    } = req.body;

    // Warn if user tried to change restricted fields
    const restricted = ['name', 'email', 'course', 'branch', 'admissionType', 'admissionDate', 'session', 'isPlaced', 'placedCompany', 'placedPackage', 'password'];
    const attempted  = restricted.filter((f) => req.body[f] !== undefined);
    if (attempted.length > 0) {
      return res.status(403).json({
        message: `You cannot update: ${attempted.join(', ')}. Contact admin to change these fields.`,
        restrictedFields: attempted,
      });
    }

    const updated = await prisma.$transaction(async (tx) => {

      // Update skills if provided
      if (skills !== undefined) {
        if (!Array.isArray(skills)) {
          throw new Error('skills must be an array of strings');
        }
        await tx.studentSkill.deleteMany({ where: { studentId } });
        if (skills.length > 0) {
          await tx.studentSkill.createMany({
            data:           skills.map((skill) => ({ studentId, skill: skill.trim() })),
            skipDuplicates: true,
          });
        }
      }

      // Update education if provided
      if (education !== undefined) {
        if (!Array.isArray(education)) {
          throw new Error('education must be an array');
        }
        // Only allow updating 10th and 12th — delete existing and re-insert
        await tx.education.deleteMany({ where: { studentId } });
        if (education.length > 0) {
          await tx.education.createMany({
            data: education.map((e) => ({
              studentId,
              type:       e.type       || null,
              board:      e.board      || null,
              percentage: e.percentage || null,
              year:       e.year       || null,
            })),
          });
        }
      }

      // Build student update data — only include defined fields
      const updateData = {};
      if (dob              !== undefined) updateData.dob              = dob;
      if (gender           !== undefined) updateData.gender           = gender;
      if (parentName       !== undefined) updateData.parentName       = parentName;
      if (category         !== undefined) updateData.category         = category;
      if (studentMobile    !== undefined) updateData.studentMobile    = studentMobile;
      if (parentMobile     !== undefined) updateData.parentMobile     = parentMobile;
      if (permanentAddress !== undefined) updateData.permanentAddress = permanentAddress;
      if (currentAddress   !== undefined) updateData.currentAddress   = currentAddress;
      if (cgpa             !== undefined) updateData.cgpa             = parseFloat(cgpa);

      return tx.student.update({
        where: { id: studentId },
        data:  updateData,
        include: {
          user:      { select: { id: true, name: true, email: true, role: true } },
          education: true,
          skills:    true,
        },
      });
    });

    res.json({
      message: 'Profile updated successfully',
      student: updated,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ══════════════════════════════════════════════════════════════════════════════
// PUT /api/profile/hr
// HR updates their OWN profile
//
// ALLOWED fields:
//   designation, department, phone, company
//
// NOT ALLOWED:
//   name, email, password  (admin only)
// ══════════════════════════════════════════════════════════════════════════════
router.put('/hr', protect, authorize('hr'), async (req, res) => {
  try {
    // Warn if restricted fields are attempted
    const restricted = ['name', 'email', 'password', 'role'];
    const attempted  = restricted.filter((f) => req.body[f] !== undefined);
    if (attempted.length > 0) {
      return res.status(403).json({
        message: `You cannot update: ${attempted.join(', ')}. Contact admin to change these fields.`,
        restrictedFields: attempted,
      });
    }

    const { designation, department, phone, company } = req.body;

    // Build update object — only defined fields
    const updateData = {};
    if (designation !== undefined) updateData.designation = designation;
    if (department  !== undefined) updateData.department  = department;
    if (phone       !== undefined) updateData.phone       = phone;
    if (company     !== undefined) updateData.company     = company;

    if (Object.keys(updateData).length === 0) {
      return res.status(400).json({ message: 'No valid fields provided to update' });
    }

    const hrProfile = await prisma.hrProfile.update({
      where:   { userId: req.user.id },
      data:    updateData,
      include: {
        user: { select: { id: true, name: true, email: true, role: true } },
      },
    });

    res.json({
      message: 'Profile updated successfully',
      hr:      hrProfile,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ══════════════════════════════════════════════════════════════════════════════
// PUT /api/profile/change-password
// Any role — change own password
// Requires: currentPassword, newPassword
// ══════════════════════════════════════════════════════════════════════════════
router.put('/change-password', protect, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: 'currentPassword and newPassword are required' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ message: 'New password must be at least 6 characters' });
    }

    // Verify current password
    const bcrypt = require('bcryptjs');
    const user   = await prisma.user.findUnique({ where: { id: req.user.id } });
    const isMatch = await bcrypt.compare(currentPassword, user.password);

    if (!isMatch) {
      return res.status(401).json({ message: 'Current password is incorrect' });
    }

    const hashed = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({
      where: { id: req.user.id },
      data:  { password: hashed },
    });

    res.json({ message: 'Password changed successfully' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
