// src/routes/resume.js
// PDF-only resume upload + custom scoring — NO AI used

const express  = require('express');
const router   = express.Router();
const path     = require('path');
const fs       = require('fs');
const multer   = require('multer');
const pdfParse = require('pdf-parse');
const prisma   = require('../lib/prisma');
const { protect, authorize }  = require('../middleware/auth');
const { parseResume }         = require('../services/resumeParser');

// ── PDF-only multer config ────────────────────────────────────────────────────
const uploadDir = path.join(process.cwd(), process.env.UPLOAD_DIR || 'uploads', 'resumes');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename:    (req, file, cb) => cb(null, `resume_${req.user.id}_${Date.now()}.pdf`),
});

const pdfOnly = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB max
  fileFilter: (req, file, cb) => {
    const ext  = path.extname(file.originalname).toLowerCase();
    const mime = file.mimetype;
    if (ext === '.pdf' && (mime === 'application/pdf' || mime === 'application/octet-stream')) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF files are allowed. Please upload your resume as a PDF.'), false);
    }
  },
});

// ── POST /api/resume/upload ───────────────────────────────────────────────────
router.post('/upload', protect, authorize('student'), pdfOnly.single('resume'), async (req, res) => {
  if (!req.file) return res.status(400).json({ message: 'No PDF file uploaded' });

  const studentId = req.user.student?.id;
  if (!studentId) return res.status(400).json({ message: 'Student profile not found' });

  try {
    // Step 1: Extract text from PDF
    const buffer = fs.readFileSync(req.file.path);
    let pdfData;
    try {
      pdfData = await pdfParse(buffer);
    } catch (pdfErr) {
      fs.unlinkSync(req.file.path);
      return res.status(400).json({
        message: 'Could not read PDF. Make sure it is a text-based PDF (not a scanned image).',
      });
    }

    const rawText = pdfData.text;
    if (!rawText || rawText.trim().length < 50) {
      fs.unlinkSync(req.file.path);
      return res.status(400).json({
        message: 'PDF appears to be a scanned image or is empty. Please upload a text-based PDF.',
      });
    }

    // Step 2: Get student profile for context
    const student = await prisma.student.findUnique({
      where:   { id: studentId },
      include: { skills: true },
    });

    // Step 3: Run custom parser — pure code, no AI
    let result;
    try {
      result = parseResume(rawText, { branch: student.branch, course: student.course });
    } catch (parseErr) {
      fs.unlinkSync(req.file.path);
      return res.status(400).json({ message: parseErr.message });
    }

    // Step 4: Delete old resume file if exists
    if (student.resumeUrl) {
      const oldPath = path.join(process.cwd(), student.resumeUrl);
      if (fs.existsSync(oldPath)) {
        try { fs.unlinkSync(oldPath); } catch (_) {}
      }
    }

    // Step 5: Save everything in one transaction
    const resumeUrl = `/uploads/resumes/${req.file.filename}`;

    const analysis = await prisma.$transaction(async (tx) => {
      // Update student resume fields
      await tx.student.update({
        where: { id: studentId },
        data: {
          resumeUrl,
          resumeScore:      result.totalScore,
          resumeAnalyzedAt: new Date(),
        },
      });

      // Replace skills
      if (result.parsed.skills.length > 0) {
        await tx.studentSkill.deleteMany({ where: { studentId } });
        await tx.studentSkill.createMany({
          data:           result.parsed.skills.map(skill => ({ studentId, skill })),
          skipDuplicates: true,
        });
      }

      // Replace experiences
      await tx.experience.deleteMany({ where: { studentId } });
      if (result.parsed.experiences.length > 0) {
        await tx.experience.createMany({
          data: result.parsed.experiences.map(e => ({
            studentId,
            company:     e.company     || null,
            role:        e.role        || null,
            startDate:   e.startDate   || null,
            endDate:     e.endDate     || null,
            description: e.description || null,
            isCurrent:   e.isCurrent   || false,
          })),
        });
      }

      // Replace projects
      await tx.project.deleteMany({ where: { studentId } });
      if (result.parsed.projects.length > 0) {
        await tx.project.createMany({
          data: result.parsed.projects.map(p => ({
            studentId,
            title:       p.title       || null,
            description: p.description || null,
            techStack:   p.techStack   || null,
            link:        p.link        || null,
            duration:    p.duration    || null,
          })),
        });
      }

      // Upsert resume analysis record
      return tx.resumeAnalysis.upsert({
        where:  { studentId },
        create: buildAnalysis(studentId, result),
        update: buildAnalysis(studentId, result),
      });
    });

    res.json({
      message:   'Resume uploaded and analyzed successfully',
      resumeUrl,
      score:     result.totalScore,
      analysis: {
        ...analysis,
        breakdown: result.breakdown,
        feedback:  result.feedback,
        parsed:    result.parsed,
      },
    });

  } catch (err) {
    if (req.file?.path && fs.existsSync(req.file.path)) {
      try { fs.unlinkSync(req.file.path); } catch (_) {}
    }
    console.error('Resume upload error:', err);
    res.status(500).json({ message: 'Resume processing failed: ' + err.message });
  }
});

// ── GET /api/resume/analysis ──────────────────────────────────────────────────
router.get('/analysis', protect, authorize('student'), async (req, res) => {
  try {
    const studentId = req.user.student?.id;
    if (!studentId) return res.status(400).json({ message: 'Student profile not found' });

    const analysis = await prisma.resumeAnalysis.findUnique({
      where:   { studentId },
      include: {
        student: {
          select: {
            resumeUrl:    true,
            resumeScore:  true,
            resumeAnalyzedAt: true,
            skills:       true,
            experiences:  true,
            projects:     true,
          },
        },
      },
    });

    if (!analysis) {
      return res.status(404).json({
        message: 'No resume uploaded yet. Please upload your resume to get your score.',
      });
    }

    res.json(analysis);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── POST /api/resume/reanalyze ────────────────────────────────────────────────
// Re-run parser on existing uploaded PDF (no re-upload needed)
router.post('/reanalyze', protect, authorize('student'), async (req, res) => {
  try {
    const studentId = req.user.student?.id;
    const student   = await prisma.student.findUnique({
      where:   { id: studentId },
      include: { skills: true },
    });

    if (!student?.resumeUrl) {
      return res.status(400).json({ message: 'No resume found. Please upload your resume first.' });
    }

    const filePath = path.join(process.cwd(), student.resumeUrl);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ message: 'Resume file not found. Please re-upload your resume.' });
    }

    const buffer  = fs.readFileSync(filePath);
    const pdfData = await pdfParse(buffer);
    const result  = parseResume(pdfData.text, { branch: student.branch, course: student.course });

    const analysis = await prisma.resumeAnalysis.upsert({
      where:  { studentId },
      create: buildAnalysis(studentId, result),
      update: buildAnalysis(studentId, result),
    });

    await prisma.student.update({
      where: { id: studentId },
      data:  { resumeScore: result.totalScore, resumeAnalyzedAt: new Date() },
    });

    res.json({
      message:  'Resume re-analyzed successfully',
      score:    result.totalScore,
      analysis: { ...analysis, breakdown: result.breakdown, feedback: result.feedback, parsed: result.parsed },
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── GET /api/resume/analysis/:studentId (Admin / HR) ─────────────────────────
router.get('/analysis/:studentId', protect, authorize('admin', 'hr'), async (req, res) => {
  try {
    const analysis = await prisma.resumeAnalysis.findUnique({
      where:   { studentId: req.params.studentId },
      include: {
        student: {
          include: {
            user:        { select: { name: true, email: true } },
            skills:      true,
            experiences: true,
            projects:    true,
          },
        },
      },
    });
    if (!analysis) return res.status(404).json({ message: 'No resume analysis found for this student' });
    res.json(analysis);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── Helper ────────────────────────────────────────────────────────────────────
function buildAnalysis(studentId, result) {
  return {
    studentId,
    totalScore:        result.totalScore,
    skillsScore:       result.breakdown.skillsScore,
    educationScore:    result.breakdown.educationScore,
    experienceScore:   result.breakdown.experienceScore,
    projectsScore:     result.breakdown.projectsScore,
    presentationScore: result.breakdown.presentationScore,
    skillsFound:       result.parsed.skills        || [],
    experienceYears:   result.parsed.experienceYears || 0,
    projectCount:      result.parsed.projectCount   || 0,
    hasLinkedIn:       result.parsed.hasLinkedIn    || false,
    hasGitHub:         result.parsed.hasGitHub      || false,
    hasSummary:        result.parsed.hasSummary     || false,
    strengths:         result.feedback.strengths    || [],
    improvements:      result.feedback.improvements || [],
    tips:              result.feedback.tips         || [],
    analyzedAt:        new Date(),
  };
}

module.exports = router;
