# Placemate Backend v2 — PostgreSQL + Prisma

Node.js + Express + PostgreSQL + Prisma ORM with AI-powered resume parsing.

---

## What's New in v2

- ✅ **Resume Upload + AI Parsing** — upload PDF, Claude AI extracts skills, experience, projects
- ✅ **Resume Score (0–100)** — scored across 5 categories with breakdown
- ✅ **Improvement Tips** — AI gives actionable tips to improve the resume
- ✅ **Smart Job Matching** — `matchedJobs` vs `otherJobs` split for students
- ✅ **Skill match detail** — shows `matchedSkills` and `missingSkills` per job
- ✅ **Application detail** — students see full job info + status history on each application
- ✅ **Status history** — every status change is logged with timestamp + note
- ✅ **Experience + Projects** — auto-parsed from resume and stored in DB

---

## Setup

```bash
npm install
cp .env.example .env
# Edit .env — set DATABASE_URL, JWT_SECRET, ANTHROPIC_API_KEY

npm run db:migrate   # create all tables
npm run db:seed      # insert sample data
npm run dev          # start server
```

---

## Environment Variables

```env
DATABASE_URL="postgresql://postgres:password@localhost:5432/placemate"
JWT_SECRET=your_long_random_secret
JWT_EXPIRES_IN=7d
PORT=5000
ANTHROPIC_API_KEY=sk-ant-...   ← get from console.anthropic.com
UPLOAD_DIR=uploads
```

---

## API Reference

### 🔐 Auth `/api/auth`
| Method | Endpoint | Auth | Role | Description |
|--------|----------|------|------|-------------|
| POST | `/login` | ❌ | — | Login |
| GET | `/me` | ✅ | any | Current user |
| POST | `/create-student` | ✅ | admin | Create student |
| POST | `/create-hr` | ✅ | admin | Create HR |

---

### 📄 Resume `/api/resume`
| Method | Endpoint | Role | Description |
|--------|----------|------|-------------|
| POST | `/upload` | student | Upload PDF resume → auto analyze |
| GET | `/analysis` | student | Get my latest analysis |
| POST | `/reanalyze` | student | Re-run AI on existing resume |
| GET | `/analysis/:studentId` | admin/hr | View any student's analysis |

#### POST `/api/resume/upload`
- Content-Type: `multipart/form-data`
- Field name: `resume`
- Accepted: `.pdf`, `.doc`, `.docx` (max 5MB)

#### Response
```json
{
  "message": "Resume uploaded and analyzed successfully",
  "resumeUrl": "/uploads/resume_abc123_1234567890.pdf",
  "analysis": {
    "totalScore": 72,
    "breakdown": {
      "skillsScore": 24,
      "educationScore": 16,
      "experienceScore": 14,
      "projectsScore": 12,
      "presentationScore": 6
    },
    "skillsFound": ["Python", "React", "SQL", "Git"],
    "experienceYears": 0.5,
    "projectCount": 3,
    "hasLinkedIn": true,
    "hasGitHub": false,
    "hasSummary": false,
    "strengths": [
      "Strong technical skill set with Python and React",
      "Good project portfolio with 3 projects"
    ],
    "improvements": [
      "No GitHub profile linked",
      "Missing professional summary"
    ],
    "tips": [
      "Add a GitHub profile with pinned repositories",
      "Write a 3-line professional summary at the top",
      "Quantify your achievements — e.g. 'Reduced load time by 40%'"
    ]
  }
}
```

---

### 💼 Jobs `/api/jobs`
| Method | Endpoint | Role | Description |
|--------|----------|------|-------------|
| GET | `/` | any | List jobs — students get split response |
| GET | `/:id` | any | Single job + match info |
| POST | `/` | hr/admin | Create job |
| PUT | `/:id` | hr/admin | Update job |
| DELETE | `/:id` | hr/admin | Delete job |
| POST | `/:id/apply` | student | Apply to job |
| GET | `/:id/applicants` | hr/admin | All applicants for a job |

#### GET `/api/jobs` — Student response
```json
{
  "matchedJobs": [
    {
      "id": "...",
      "role": "Software Engineer Intern",
      "company": "Google India",
      "matchPercent": 87,
      "matchedSkills": ["Python", "SQL"],
      "missingSkills": ["Kubernetes"],
      "cgpaEligible": true,
      "branchEligible": true,
      "hasApplied": false,
      "applicants": 45
    }
  ],
  "otherJobs": [...],
  "total": 12,
  "matchedCount": 4,
  "otherCount": 8
}
```

#### POST `/api/jobs/:id/apply`
```json
Request:  { "coverNote": "I am very interested in this role..." }
Response: { "message": "Applied successfully", "application": {...}, "matchPercent": 87 }
```

---

### 📋 Applications `/api/applications`
| Method | Endpoint | Role | Description |
|--------|----------|------|-------------|
| GET | `/` | student | My applications with full job detail |
| GET | `/:id` | student | Single application detail + status history |
| GET | `/my` | hr | Applications on my jobs (sorted by match%) |
| GET | `/all` | admin | All applications |
| PUT | `/:id/status` | hr/admin | Update status + append to history |
| GET | `/analytics/recruiter` | hr | Recruiter stats |

#### GET `/api/applications` — Student sees full detail per application
```json
[{
  "id": "...",
  "status": "Shortlisted",
  "appliedAt": "2026-04-01T10:00:00Z",
  "matchPercent": 87,
  "coverNote": "I am very interested...",
  "statusHistory": [
    { "status": "Applied",     "changedAt": "2026-04-01T10:00:00Z", "note": "Application submitted" },
    { "status": "Shortlisted", "changedAt": "2026-04-03T14:00:00Z", "note": "Strong profile" }
  ],
  "job": {
    "role": "Software Engineer Intern",
    "company": "Google India",
    "location": "Bangalore",
    "ctc": "₹80,000/month",
    "deadline": "2026-04-15",
    "requiredSkills": ["Python", "SQL"],
    "totalApplicants": 89,
    "postedBy": {
      "name": "Priya Sharma",
      "company": "Google India",
      "designation": "Campus Recruiter",
      "phone": "9988776655"
    }
  }
}]
```

#### PUT `/api/applications/:id/status`
```json
Request:  { "status": "Shortlisted", "note": "Strong GitHub profile" }
```

---

### 👮 Admin `/api/admin` _(admin only)_
| GET | `/stats` | Dashboard stats |
| GET | `/students` | All students |
| PUT | `/update-student/:id` | Update student |
| GET | `/hr-list` | All HR users |
| PUT | `/update-hr/:id` | Update HR |
| GET/POST | `/drives` | Drives CRUD |
| GET/POST | `/companies` | Companies CRUD |
| GET/POST | `/notifications` | Notifications |
| GET | `/analytics` | Full analytics |

---

### 📅 Events `/api/events`
| GET/POST | `/` | List / Create |
| GET/PUT/DELETE | `/:id` | Single event ops |

---

## Resume Scoring Breakdown

| Category | Max Points | What's checked |
|----------|-----------|----------------|
| Skills | 30 | Number of skills, technical relevance, variety |
| Education | 20 | CGPA/marks, degree, certifications |
| Experience | 20 | Internships, part-time, relevant work |
| Projects | 20 | Count, complexity, tech stack diversity |
| Presentation | 10 | Summary, LinkedIn, GitHub, formatting |

---

## Match Percent Algorithm

```
Skills match  → 50 points (matched skills / total required skills × 50)
CGPA match    → 25 points (full if eligible, 12 if within 0.5 below)
Branch match  → 25 points (full if branch matches or no restriction)
Total         → 0-100%

matchedJobs   → matchPercent ≥ 60%
otherJobs     → matchPercent < 60%
```
