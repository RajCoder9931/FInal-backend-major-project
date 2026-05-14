// src/routes/applications.js

const express = require('express');
const { refreshAnalytics } = require('./studentAnalytics');

const router = express.Router();

const prisma = require('../lib/prisma');

const {
  protect,
  authorize,
} = require('../middleware/auth');

// ─────────────────────────────────────────────────────────────
// GET /api/applications
// Student: own applications with full job detail
// ─────────────────────────────────────────────────────────────
router.get(
  '/',
  protect,
  authorize('student'),
  async (req, res) => {
    try {
      const studentId =
        req.user.student?.id;

      if (!studentId) {
        return res
          .status(400)
          .json({
            message:
              'Student profile not found',
          });
      }

      const applications =
        await prisma.application.findMany(
          {
            where: {
              studentId,
            },

            include: {
              job: {
                include: {
                  branches: true,

                  skills: true,

                  postedBy: {
                    select: {
                      name: true,

                      hrProfile:
                        {
                          select:
                            {
                              company:
                                true,

                              designation:
                                true,

                              phone:
                                true,
                            },
                        },
                    },
                  },

                  _count: {
                    select: {
                      applications:
                        true,
                    },
                  },
                },
              },
            },

            orderBy: {
              appliedAt:
                'desc',
            },
          }
        );

      const result =
        applications.map(
          app => ({
            id: app.id,

            status:
              app.status,

            appliedAt:
              app.appliedAt,

            updatedAt:
              app.updatedAt,

            coverNote:
              app.coverNote,

            matchPercent:
              app.matchPercent,

            statusHistory:
              app.statusHistory,

            job: {
              id: app.job.id,

              role:
                app.job.role,

              company:
                app.job.company,

              logo:
                app.job.logo,

              type:
                app.job.type,

              location:
                app.job.location,

              ctc:
                app.job.ctc,

              stipend:
                app.job.stipend,

              deadline:
                app.job.deadline,

              description:
                app.job.description,

              status:
                app.job.status,

              requiredSkills:
                app.job.skills.map(
                  s =>
                    s.skill
                ),

              branches:
                app.job.branches.map(
                  b =>
                    b.branch
                ),

              minCGPA:
                app.job.minCGPA,

              totalApplicants:
                app.job._count
                  .applications,

              postedBy: {
                name:
                  app.job
                    .postedBy
                    .name,

                company:
                  app.job
                    .postedBy
                    .hrProfile
                    ?.company,

                designation:
                  app.job
                    .postedBy
                    .hrProfile
                    ?.designation,

                phone:
                  app.job
                    .postedBy
                    .hrProfile
                    ?.phone,
              },
            },
          })
        );

      res.json(result);
    } catch (err) {
      res.status(500).json({
        message:
          err.message,
      });
    }
  }
);

// ─────────────────────────────────────────────────────────────
// GET /api/applications/my
// HR: applications on their posted jobs
// ─────────────────────────────────────────────────────────────
router.get(
  '/my',
  protect,
  authorize('hr'),
  async (req, res) => {
    try {
      const applications =
        await prisma.application.findMany(
          {
            where: {
              job: {
                postedById:
                  req.user.id,
              },
            },

            include: {
              student: {
                include: {
                  user: {
                    select:
                      {
                        name: true,
                        email:
                          true,
                      },
                  },

                  skills: true,

                  experiences:
                    true,

                  projects: true,

                  resumeAnalysis:
                    {
                      select:
                        {
                          totalScore:
                            true,

                          strengths:
                            true,

                          tips: true,
                        },
                    },
                },
              },

              job: {
                select: {
                  id: true,

                  role: true,

                  company:
                    true,

                  type: true,

                  location:
                    true,

                  ctc: true,
                },
              },
            },

            orderBy: [
              {
                matchPercent:
                  'desc',
              },

              {
                appliedAt:
                  'desc',
              },
            ],
          }
        );

      res.json(
        applications
      );
    } catch (err) {
      res.status(500).json({
        message:
          err.message,
      });
    }
  }
);

// ─────────────────────────────────────────────────────────────
// GET /api/applications/all
// Admin: all applications
// ─────────────────────────────────────────────────────────────
router.get(
  '/all',
  protect,
  authorize('admin'),
  async (req, res) => {
    try {
      const {
        status,
        jobId,
      } = req.query;

      const where = {};

      if (status) {
        where.status =
          status;
      }

      if (jobId) {
        where.jobId =
          jobId;
      }

      const applications =
        await prisma.application.findMany(
          {
            where,

            include: {
              student: {
                include: {
                  user: {
                    select:
                      {
                        name: true,
                        email:
                          true,
                      },
                  },
                },
              },

              job: {
                select: {
                  id: true,

                  role: true,

                  company:
                    true,

                  type: true,

                  location:
                    true,
                },
              },
            },

            orderBy: {
              appliedAt:
                'desc',
            },
          }
        );

      res.json(
        applications
      );
    } catch (err) {
      res.status(500).json({
        message:
          err.message,
      });
    }
  }
);

// ─────────────────────────────────────────────────────────────
// GET /api/applications/:id
// Student: single application detail
// IMPORTANT: KEEP THIS AFTER /my and /all
// ─────────────────────────────────────────────────────────────
router.get(
  '/:id',
  protect,
  authorize('student'),
  async (req, res) => {
    try {
      const studentId =
        req.user.student?.id;

      const app =
        await prisma.application.findFirst(
          {
            where: {
              id: req
                .params.id,

              studentId,
            },

            include: {
              job: {
                include: {
                  branches:
                    true,

                  skills:
                    true,

                  postedBy:
                    {
                      select:
                        {
                          name: true,

                          email:
                            true,

                          hrProfile:
                            true,
                        },
                    },

                  _count: {
                    select:
                      {
                        applications:
                          true,
                      },
                  },
                },
              },
            },
          }
        );

      if (!app) {
        return res
          .status(404)
          .json({
            message:
              'Application not found',
          });
      }

      res.json({
        id: app.id,

        status:
          app.status,

        appliedAt:
          app.appliedAt,

        updatedAt:
          app.updatedAt,

        coverNote:
          app.coverNote,

        matchPercent:
          app.matchPercent,

        statusHistory:
          app.statusHistory,

        job: {
          ...app.job,

          requiredSkills:
            app.job.skills.map(
              s =>
                s.skill
            ),

          branchesList:
            app.job.branches.map(
              b =>
                b.branch
            ),

          totalApplicants:
            app.job._count
              .applications,
        },
      });
    } catch (err) {
      res.status(500).json({
        message:
          err.message,
      });
    }
  }
);

// ─────────────────────────────────────────────────────────────
// PUT /api/applications/:id/status
// HR/Admin: update application status
// ─────────────────────────────────────────────────────────────
router.put(
  '/:id/status',
  protect,
  authorize(
    'hr',
    'admin'
  ),
  async (req, res) => {
    try {
      const {
        status,
        note,
      } = req.body;

      const valid = [
        'Applied',
        'Shortlisted',
        'Interviewed',
        'Selected',
        'Rejected',
      ];

      if (
        !valid.includes(
          status
        )
      ) {
        return res
          .status(400)
          .json({
            message: `Status must be one of: ${valid.join(
              ', '
            )}`,
          });
      }

      const existing =
        await prisma.application.findUnique(
          {
            where: {
              id: req
                .params.id,
            },
          }
        );

      if (!existing) {
        return res
          .status(404)
          .json({
            message:
              'Application not found',
          });
      }

      const history =
        Array.isArray(
          existing.statusHistory
        )
          ? existing.statusHistory
          : [];

      history.push({
        status,

        changedAt:
          new Date().toISOString(),

        note:
          note || null,
      });

      const application =
        await prisma.$transaction(
          async tx => {
            const updated =
              await tx.application.update(
                {
                  where: {
                    id: req
                      .params
                      .id,
                  },

                  data: {
                    status,

                    statusHistory:
                      history,
                  },

                  include: {
                    student:
                      {
                        include:
                          {
                            user: {
                              select:
                                {
                                  name:
                                    true,

                                  email:
                                    true,
                                },
                            },
                          },
                      },

                    job: {
                      select:
                        {
                          role:
                            true,

                          company:
                            true,
                        },
                    },
                  },
                }
              );

            if (
              status ===
              'Selected'
            ) {
              await tx.student.update(
                {
                  where: {
                    id: updated
                      .student
                      .id,
                  },

                  data: {
                    isPlaced:
                      true,

                    placedCompany:
                      updated
                        .job
                        .company,
                  },
                }
              );
            }

            return updated;
          }
        );

      refreshAnalytics(
        application
          .student.id
      ).catch(() => {});

      res.json({
        message:
          'Status updated',

        application,
      });
    } catch (err) {
      res.status(500).json({
        message:
          err.message,
      });
    }
  }
);

// ─────────────────────────────────────────────────────────────
// GET /api/applications/analytics/recruiter
// HR analytics
// ─────────────────────────────────────────────────────────────
router.get(
  '/analytics/recruiter',
  protect,
  authorize('hr'),
  async (req, res) => {
    try {
      const totalJobs =
        await prisma.job.count(
          {
            where: {
              postedById:
                req.user.id,
            },
          }
        );

      const statusCounts =
        await prisma.application.groupBy(
          {
            by: [
              'status',
            ],

            where: {
              job: {
                postedById:
                  req.user.id,
              },
            },

            _count: {
              id: true,
            },
          }
        );

      const counts = {};

      statusCounts.forEach(
        s => {
          counts[
            s.status
          ] =
            s._count.id;
        }
      );

      const perJob =
        await prisma.job.findMany(
          {
            where: {
              postedById:
                req.user.id,
            },

            select: {
              id: true,

              role: true,

              company:
                true,

              status: true,

              _count: {
                select:
                  {
                    applications:
                      true,
                  },
              },
            },

            orderBy: {
              createdAt:
                'desc',
            },
          }
        );

      res.json({
        totalJobs,

        totalApplications:
          Object.values(
            counts
          ).reduce(
            (a, b) =>
              a + b,
            0
          ),

        shortlisted:
          counts[
            'Shortlisted'
          ] || 0,

        selected:
          counts[
            'Selected'
          ] || 0,

        rejected:
          counts[
            'Rejected'
          ] || 0,

        interviewed:
          counts[
            'Interviewed'
          ] || 0,

        applied:
          counts[
            'Applied'
          ] || 0,

        perJob: perJob.map(
          j => ({
            ...j,

            applications:
              j._count
                .applications,
          })
        ),
      });
    } catch (err) {
      res.status(500).json({
        message:
          err.message,
      });
    }
  }
);

module.exports = router;