// src/routes/jobs.js

const express = require('express');
const router  = express.Router();
const prisma  = require('../lib/prisma');
const { protect, authorize } = require('../middleware/auth');

// ── Helper: compute match score for a student against a job ──────────────────
function computeMatch(job, student) {
  if (!student) return { matchPercent: 0, matchedSkills: [], missingSkills: [] };

  const studentSkillNames = (student.skills || []).map((s) => s.skill.toLowerCase());
  const jobSkills         = (job.skills     || []).map((s) => s.skill.toLowerCase());
  const jobBranches       = (job.branches   || []).map((b) => b.branch);

  let score = 0;

  // Skills match (50 points)
  const matchedSkills  = jobSkills.filter((s) => studentSkillNames.includes(s));
  const missingSkills  = jobSkills.filter((s) => !studentSkillNames.includes(s));
  const skillScore     = jobSkills.length
    ? Math.round((matchedSkills.length / jobSkills.length) * 50)
    : 50; // no skill requirement → full points
  score += skillScore;

  // CGPA match (25 points)
  const cgpa = student.cgpa || 0;
  if (cgpa >= job.minCGPA)            score += 25;
  else if (cgpa >= job.minCGPA - 0.5) score += 12; // partial credit

  // Branch match (25 points)
  if (!jobBranches.length || jobBranches.includes(student.branch)) score += 25;

  return {
    matchPercent:  Math.min(score, 100),
    matchedSkills: matchedSkills.map((s) => s.charAt(0).toUpperCase() + s.slice(1)),
    missingSkills: missingSkills.map((s) => s.charAt(0).toUpperCase() + s.slice(1)),
    cgpaEligible:  cgpa >= job.minCGPA,
    branchEligible:!jobBranches.length || jobBranches.includes(student.branch),
  };
}

// ── GET /api/jobs ─────────────────────────────────────────────────────────────
// Returns two lists for students: matched jobs + other jobs
// For admin/HR: returns flat list
router.get('/', protect, async (req, res) => {
  try {
    const { status, type, branch, search } = req.query;

    const where = {};
    if (status) where.status = status;
    if (type)   where.type   = type;
    if (branch) where.branches = { some: { branch } };
    if (search) {
      where.OR = [
        { role:    { contains: search, mode: 'insensitive' } },
        { company: { contains: search, mode: 'insensitive' } },
        { location:{ contains: search, mode: 'insensitive' } },
      ];
    }

    const jobs = await prisma.job.findMany({
      where,
      include: {
        branches:     true,
        skills:       true,
        postedBy:     { select: { id: true, name: true, hrProfile: { select: { company: true } } } },
        _count:       { select: { applications: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    // Get student's applied job IDs
    let appliedJobIds = new Set();
    if (req.user.role === 'student' && req.user.student) {
      const applied = await prisma.application.findMany({
        where:  { studentId: req.user.student.id },
        select: { jobId: true },
      });
      appliedJobIds = new Set(applied.map((a) => a.jobId));
    }

    // Enrich each job
    const enriched = jobs.map((job) => {
      const base = {
        ...job,
        applicants:     job._count.applications,
        requiredSkills: job.skills.map((s) => s.skill),
        branchesList:   job.branches.map((b) => b.branch),
        hasApplied:     appliedJobIds.has(job.id),
      };
      delete base._count;

      if (req.user.role === 'student' && req.user.student) {
        const match = computeMatch(job, req.user.student);
        return { ...base, ...match };
      }
      return base;
    });

    // For students: split into matched vs other
    if (req.user.role === 'student') {
      const matchedJobs = enriched
        .filter((j) => j.matchPercent >= 60)
        .sort((a, b) => b.matchPercent - a.matchPercent);

      const otherJobs = enriched
        .filter((j) => j.matchPercent < 60)
        .sort((a, b) => b.matchPercent - a.matchPercent);

      return res.json({
        matchedJobs,   // high match ≥ 60%
        otherJobs,     // lower match — student can still explore
        total:         enriched.length,
        matchedCount:  matchedJobs.length,
        otherCount:    otherJobs.length,
      });
    }

    res.json(enriched);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── GET /api/jobs/:id ─────────────────────────────────────────────────────────
router.get('/:id', protect, async (req, res) => {
  try {
    const job = await prisma.job.findUnique({
      where:   { id: req.params.id },
      include: {
        branches:     true,
        skills:       true,
        postedBy:     { select: { id: true, name: true, hrProfile: { select: { company: true, phone: true } } } },
        _count:       { select: { applications: true } },
      },
    });
    if (!job) return res.status(404).json({ message: 'Job not found' });

    const result = {
      ...job,
      applicants:     job._count.applications,
      requiredSkills: job.skills.map((s) => s.skill),
      branchesList:   job.branches.map((b) => b.branch),
    };
    delete result._count;

    // For students: add match info + application status
    if (req.user.role === 'student' && req.user.student) {
      const match = computeMatch(job, req.user.student);

      const application = await prisma.application.findUnique({
        where: {
          studentId_jobId: {
            studentId: req.user.student.id,
            jobId:     req.params.id,
          },
        },
      });

      return res.json({
        ...result,
        ...match,
        application: application || null,
        hasApplied:  !!application,
      });
    }

    res.json(result);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── POST /api/jobs ────────────────────────────────────────────────────────────
router.post('/', protect, authorize('hr', 'admin'), async (req, res) => {
  try {
    const {
      role,
      companyId,
      logo,
      type,
      location,
      ctc,
      stipend,
      minCGPA,
      deadline,
      description,
      driveId,
      branches = [],
      requiredSkills = [],
    } = req.body;

    // Find selected company
    const selectedCompany = await prisma.company.findUnique({
      where: { id: companyId },
    });

    if (!selectedCompany) {
      return res.status(404).json({
        message: 'Company not found',
      });
    }

    // HR can create only own company jobs
    if (req.user.role === 'hr') {
      const hrProfile = await prisma.hrProfile.findUnique({
        where: { userId: req.user.id },
      });

      if (!hrProfile) {
        return res.status(404).json({
          message: 'HR profile not found',
        });
      }

      if (hrProfile.company !== selectedCompany.name) {
        return res.status(403).json({
          message: 'You can only create jobs for your own company',
        });
      }
    }

    const job = await prisma.job.create({
      data: {
        role,
        company: selectedCompany.name,
        logo: selectedCompany.logoUrl || logo,
        type,
        location,
        ctc,
        stipend,

        minCGPA: parseFloat(minCGPA) || 0,

        deadline,
        description,
        driveId,

        postedById: req.user.id,

        branches: {
          create: branches.map((branch) => ({
            branch,
          })),
        },

        skills: {
          create: requiredSkills.map((skill) => ({
            skill,
          })),
        },
      },

      include: {
        branches: true,
        skills: true,
      },
    });

    res.status(201).json({
      message: 'Job posted successfully',
      job,
    });

  } catch (err) {
    res.status(500).json({
      message: err.message,
    });
  }
});

// ── PUT /api/jobs/:id ─────────────────────────────────────────────────────────
router.put('/:id', protect, authorize('hr', 'admin'), async (req, res) => {
  try {
    const {
      role, company, logo, type, location, ctc, stipend,
      minCGPA, deadline, description, status,
      branches, requiredSkills,
    } = req.body;

    const job = await prisma.$transaction(async (tx) => {
      if (branches) {
        await tx.jobBranch.deleteMany({ where: { jobId: req.params.id } });
        await tx.jobBranch.createMany({
          data:           branches.map((branch) => ({ jobId: req.params.id, branch })),
          skipDuplicates: true,
        });
      }
      if (requiredSkills) {
        await tx.jobSkill.deleteMany({ where: { jobId: req.params.id } });
        await tx.jobSkill.createMany({
          data:           requiredSkills.map((skill) => ({ jobId: req.params.id, skill })),
          skipDuplicates: true,
        });
      }
      return tx.job.update({
        where: { id: req.params.id },
        data: {
          role, company, logo, type, location, ctc, stipend,
          ...(minCGPA !== undefined && { minCGPA: parseFloat(minCGPA) }),
          deadline, description, status,
        },
        include: { branches: true, skills: true },
      });
    });

    res.json({ message: 'Job updated', job });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── DELETE /api/jobs/:id ──────────────────────────────────────────────────────
router.delete('/:id', protect, authorize('hr', 'admin'), async (req, res) => {
  try {
    await prisma.job.delete({ where: { id: req.params.id } });
    res.json({ message: 'Job deleted' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── POST /api/jobs/:id/apply ──────────────────────────────────────────────────
router.post('/:id/apply', protect, authorize('student'), async (req, res) => {
  try {
    const { coverNote } = req.body;

    const job = await prisma.job.findUnique({
      where:   { id: req.params.id },
      include: { branches: true, skills: true },
    });
    if (!job)                    return res.status(404).json({ message: 'Job not found' });
    if (job.status === 'Closed') return res.status(400).json({ message: 'This job is closed' });

    const studentId = req.user.student?.id;
    if (!studentId) return res.status(400).json({ message: 'Student profile not found' });

    // Check duplicate
    const existing = await prisma.application.findUnique({
      where: { studentId_jobId: { studentId, jobId: req.params.id } },
    });
    if (existing) return res.status(400).json({ message: 'You have already applied to this job' });

    // Compute match at time of applying
    const student = await prisma.student.findUnique({
      where:   { id: studentId },
      include: { skills: true },
    });
    const { matchPercent } = computeMatch(job, student);

    // Create application with status history
    const application = await prisma.application.create({
      data: {
        studentId,
        jobId:       req.params.id,
        coverNote:   coverNote || null,
        matchPercent,
        statusHistory: [
          { status: 'Applied', changedAt: new Date().toISOString(), note: 'Application submitted' },
        ],
      },
      include: {
        job: {
          include: {
            branches: true,
            skills:   true,
            postedBy: { select: { name: true, hrProfile: { select: { company: true } } } },
          },
        },
      },
    });

    res.status(201).json({
      message:      'Applied successfully',
      application,
      matchPercent,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── GET /api/jobs/:id/applicants (HR/Admin) ───────────────────────────────────
// All students who applied to a specific job
router.get('/:id/applicants', protect, authorize('hr', 'admin'), async (req, res) => {
  try {
    const applications = await prisma.application.findMany({
      where:   { jobId: req.params.id },
      include: {
        student: {
          include: {
            user:        { select: { name: true, email: true } },
            skills:      true,
            experiences: true,
            projects:    true,
            resumeAnalysis: { select: { totalScore: true, strengths: true } },
          },
        },
      },
      orderBy: { matchPercent: 'desc' },
    });

    res.json(applications);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
