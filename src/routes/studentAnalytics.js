// src/routes/studentAnalytics.js
// Gives students a full analytics view of their job applications

const express = require('express');
const router  = express.Router();
const prisma  = require('../lib/prisma');
const { protect, authorize } = require('../middleware/auth');

// ── Helper: recompute and upsert StudentAnalytics ─────────────────────────────
async function refreshAnalytics(studentId) {
  const applications = await prisma.application.findMany({
    where:   { studentId },
    include: { job: { include: { skills: true } } },
    orderBy: { appliedAt: 'desc' },
  });

  if (applications.length === 0) {
    return prisma.studentAnalytics.upsert({
      where:  { studentId },
      create: { studentId },
      update: {
        totalApplied: 0, shortlisted: 0, interviewed: 0,
        selected: 0, rejected: 0, avgMatchPercent: 0,
        highestMatch: 0, topMissingSkills: [], lastAppliedAt: null,
        updatedAt: new Date(),
      },
    });
  }

  // Count by status
  const counts = { Applied: 0, Shortlisted: 0, Interviewed: 0, Selected: 0, Rejected: 0 };
  applications.forEach((a) => { if (counts[a.status] !== undefined) counts[a.status]++; });

  // Match stats
  const matches       = applications.map((a) => a.matchPercent || 0);
  const avgMatch      = Math.round(matches.reduce((s, m) => s + m, 0) / matches.length);
  const highestMatch  = Math.max(...matches);

  // Skill gap analysis — collect missing skills from all job skills
  // vs student's skills (fetch student skills once)
  const student       = await prisma.student.findUnique({
    where:   { id: studentId },
    include: { skills: true },
  });
  const mySkills      = new Set((student?.skills || []).map((s) => s.skill.toLowerCase()));
  const missingMap    = {};

  applications.forEach((app) => {
    app.job.skills.forEach((js) => {
      const sk = js.skill.toLowerCase();
      if (!mySkills.has(sk)) {
        missingMap[sk] = (missingMap[sk] || 0) + 1;
      }
    });
  });

  const topMissingSkills = Object.entries(missingMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([skill]) => skill.charAt(0).toUpperCase() + skill.slice(1));

  return prisma.studentAnalytics.upsert({
    where:  { studentId },
    create: {
      studentId,
      totalApplied:    applications.length,
      shortlisted:     counts.Shortlisted,
      interviewed:     counts.Interviewed,
      selected:        counts.Selected,
      rejected:        counts.Rejected,
      avgMatchPercent: avgMatch,
      highestMatch,
      topMissingSkills,
      lastAppliedAt:   applications[0]?.appliedAt || null,
    },
    update: {
      totalApplied:    applications.length,
      shortlisted:     counts.Shortlisted,
      interviewed:     counts.Interviewed,
      selected:        counts.Selected,
      rejected:        counts.Rejected,
      avgMatchPercent: avgMatch,
      highestMatch,
      topMissingSkills,
      lastAppliedAt:   applications[0]?.appliedAt || null,
      updatedAt:       new Date(),
    },
  });
}

// ── GET /api/student-analytics ────────────────────────────────────────────────
// Student's full application analytics dashboard
router.get('/', protect, authorize('student'), async (req, res) => {
  try {
    const studentId = req.user.student?.id;
    if (!studentId) return res.status(400).json({ message: 'Student profile not found' });

    // Always refresh on fetch so data is up to date
    const analytics = await refreshAnalytics(studentId);

    // Fetch all applications with job details for timeline + breakdown
    const applications = await prisma.application.findMany({
      where:   { studentId },
      include: {
        job: {
          select: {
            id:       true,
            role:     true,
            company:  true,
            logo:     true,
            type:     true,
            location: true,
            ctc:      true,
            status:   true,
          },
        },
      },
      orderBy: { appliedAt: 'desc' },
    });

    // ── Funnel ───────────────────────────────────────────────────────────────
    const total      = analytics.totalApplied;
    const funnel     = [
      { stage: 'Applied',     count: total,                  percent: 100 },
      { stage: 'Shortlisted', count: analytics.shortlisted,  percent: total ? Math.round((analytics.shortlisted / total) * 100) : 0 },
      { stage: 'Interviewed', count: analytics.interviewed,  percent: total ? Math.round((analytics.interviewed / total) * 100) : 0 },
      { stage: 'Selected',    count: analytics.selected,     percent: total ? Math.round((analytics.selected    / total) * 100) : 0 },
    ];

    // ── Monthly activity (last 6 months) ─────────────────────────────────────
    const sixMonthsAgo = new Date();
    sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);

    const monthlyRaw = await prisma.$queryRaw`
      SELECT
        TO_CHAR(DATE_TRUNC('month', "appliedAt"), 'Mon YYYY') AS month,
        COUNT(*)::int                                          AS count
      FROM applications
      WHERE "studentId" = ${studentId}
        AND "appliedAt" >= ${sixMonthsAgo}
      GROUP BY DATE_TRUNC('month', "appliedAt")
      ORDER BY DATE_TRUNC('month', "appliedAt") ASC
    `;

    // ── Status breakdown ─────────────────────────────────────────────────────
    const statusBreakdown = [
      { status: 'Applied',     count: analytics.totalApplied - analytics.shortlisted - analytics.rejected, color: '#6366f1' },
      { status: 'Shortlisted', count: analytics.shortlisted,  color: '#f59e0b' },
      { status: 'Interviewed', count: analytics.interviewed,  color: '#3b82f6' },
      { status: 'Selected',    count: analytics.selected,     color: '#10b981' },
      { status: 'Rejected',    count: analytics.rejected,     color: '#ef4444' },
    ];

    // ── Job type breakdown ────────────────────────────────────────────────────
    const typeMap = {};
    applications.forEach((a) => {
      const t = a.job.type;
      typeMap[t] = (typeMap[t] || 0) + 1;
    });
    const jobTypeBreakdown = Object.entries(typeMap).map(([type, count]) => ({ type, count }));

    // ── Top companies applied to ──────────────────────────────────────────────
    const companyMap = {};
    applications.forEach((a) => {
      companyMap[a.job.company] = (companyMap[a.job.company] || 0) + 1;
    });
    const topCompanies = Object.entries(companyMap)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([company, count]) => ({ company, count }));

    // ── Recent 5 applications ─────────────────────────────────────────────────
    const recentApplications = applications.slice(0, 5).map((a) => ({
      id:           a.id,
      status:       a.status,
      appliedAt:    a.appliedAt,
      matchPercent: a.matchPercent,
      job:          a.job,
    }));

    // ── Success rate ──────────────────────────────────────────────────────────
    const successRate = total
      ? Math.round((analytics.selected / total) * 100)
      : 0;

    const shortlistRate = total
      ? Math.round((analytics.shortlisted / total) * 100)
      : 0;

    res.json({
      summary: {
        totalApplied:    analytics.totalApplied,
        shortlisted:     analytics.shortlisted,
        interviewed:     analytics.interviewed,
        selected:        analytics.selected,
        rejected:        analytics.rejected,
        avgMatchPercent: analytics.avgMatchPercent,
        highestMatch:    analytics.highestMatch,
        successRate,
        shortlistRate,
        lastAppliedAt:   analytics.lastAppliedAt,
      },
      funnel,
      statusBreakdown,
      jobTypeBreakdown,
      topCompanies,
      topMissingSkills:   analytics.topMissingSkills,
      monthlyActivity:    monthlyRaw,
      recentApplications,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── GET /api/student-analytics/tips ───────────────────────────────────────────
// Personalized tips based on analytics + resume score
router.get('/tips', protect, authorize('student'), async (req, res) => {
  try {
    const studentId = req.user.student?.id;
    const student   = await prisma.student.findUnique({
      where:   { id: studentId },
      include: {
        resumeAnalysis:  true,
        studentAnalytics:true,
      },
    });

    const tips = [];
    const ana  = student?.studentAnalytics;
    const res_ = student?.resumeAnalysis;

    // Application tips
    if (!ana || ana.totalApplied === 0) {
      tips.push({ type: 'action',  icon: '🚀', message: 'Start applying! You have not applied to any jobs yet.' });
    } else if (ana.shortlisted === 0 && ana.totalApplied >= 5) {
      tips.push({ type: 'warning', icon: '⚠️', message: 'You applied to many jobs but have no shortlists. Check your profile and resume.' });
    }

    if (ana?.shortlistRate < 20 && ana?.totalApplied >= 3) {
      tips.push({ type: 'tip', icon: '🎯', message: 'Apply to jobs where your match percent is above 70% to improve shortlist rate.' });
    }

    if (ana?.avgMatchPercent < 50) {
      tips.push({ type: 'tip', icon: '📚', message: 'Your average job match is low. Learn the top missing skills to qualify for more roles.' });
    }

    if (ana?.topMissingSkills?.length > 0) {
      tips.push({
        type:    'skill',
        icon:    '🔧',
        message: `Top skills to learn: ${ana.topMissingSkills.slice(0, 5).join(', ')}`,
      });
    }

    // Resume tips
    if (!student?.resumeUrl) {
      tips.push({ type: 'urgent', icon: '📄', message: 'Upload your resume! Students with resumes get 3x more shortlists.' });
    } else if ((student?.resumeScore || 0) < 50) {
      tips.push({ type: 'warning', icon: '📝', message: `Your resume score is ${student.resumeScore}/100. Improve it using the tips in Resume Analysis.` });
    }

    if (res_ && !res_.hasGitHub) {
      tips.push({ type: 'tip', icon: '💻', message: 'Add a GitHub profile with projects to your resume — it significantly boosts your score.' });
    }

    if (res_ && !res_.hasSummary) {
      tips.push({ type: 'tip', icon: '✍️', message: 'Add a professional summary at the top of your resume to grab recruiter attention.' });
    }

    // General
    tips.push({ type: 'info', icon: '⏰', message: 'Apply early — jobs posted less than 48 hours ago have fewer applicants and higher selection chances.' });

    res.json({ tips });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── GET /api/student-analytics/:studentId (Admin/HR view) ─────────────────────
router.get('/:studentId', protect, authorize('admin', 'hr'), async (req, res) => {
  try {
    const analytics = await refreshAnalytics(req.params.studentId);

    const student = await prisma.student.findUnique({
      where:   { id: req.params.studentId },
      include: {
        user:          { select: { name: true, email: true } },
        resumeAnalysis:{ select: { totalScore: true, skillsFound: true } },
      },
    });

    res.json({ student, analytics });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
module.exports.refreshAnalytics = refreshAnalytics;
