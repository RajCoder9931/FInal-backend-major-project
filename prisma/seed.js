// prisma/seed.js

require('dotenv').config();
const { PrismaClient } = require('@prisma/client');
const bcrypt           = require('bcryptjs');

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Seeding database...\n');

  // ── Wipe all data (safe order — children first) ───────────────────────────
  await prisma.application.deleteMany();
  await prisma.jobSkill.deleteMany();
  await prisma.jobBranch.deleteMany();
  await prisma.job.deleteMany();
  await prisma.driveSkill.deleteMany();
  await prisma.drivesBranch.deleteMany();
  await prisma.drive.deleteMany();
  await prisma.event.deleteMany();
  await prisma.company.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.studentSkill.deleteMany();
  await prisma.education.deleteMany();
  await prisma.student.deleteMany();
  await prisma.hrProfile.deleteMany();
  await prisma.user.deleteMany();
  console.log('🗑️  Cleared existing data');

  const hash = (pw) => bcrypt.hash(pw, 10);

  // ── Admin ─────────────────────────────────────────────────────────────────
  const admin = await prisma.user.create({
    data: {
      name:     'Admin User',
      email:    'admin@placemate.com',
      password: await hash('admin123'),
      role:     'admin',
    },
  });
  console.log('👤 Admin:', admin.email);

  // ── HR ────────────────────────────────────────────────────────────────────
  const hr = await prisma.user.create({
    data: {
      name:      'Priya Sharma',
      email:     'hr@google.com',
      password:  await hash('hr123456'),
      role:      'hr',
      hrProfile: {
        create: {
          company:     'Google India',
          designation: 'Campus Recruiter',
          department:  'Talent Acquisition',
          phone:       '9988776655',
        },
      },
    },
    include: { hrProfile: true },
  });
  console.log('👔 HR:', hr.email);

  // ── Students ──────────────────────────────────────────────────────────────
  const s1 = await prisma.user.create({
    data: {
      name:     'Rahul Kumar',
      email:    'rahul@college.edu',
      password: await hash('student123'),
      role:     'student',
      student: {
        create: {
          dob: '2003-05-12', gender: 'Male',
          parentName: 'Ramesh Kumar', category: 'General',
          studentMobile: '9876543210', parentMobile: '9123456780',
          permanentAddress: 'Delhi', currentAddress: 'Noida',
          course: 'B.Tech', branch: 'CSE',
          admissionType: 'Regular', admissionDate: '2021-08-01', session: '2021-25',
          cgpa: 8.5,
          education: {
            create: [
              { type: 'tenth',   board: 'CBSE',     percentage: '85%', year: '2019' },
              { type: 'twelfth', board: 'CBSE',     percentage: '88%', year: '2021' },
            ],
          },
          skills: {
            create: [
              { skill: 'Python' }, { skill: 'SQL' }, { skill: 'JavaScript' },
            ],
          },
        },
      },
    },
    include: { student: { include: { education: true, skills: true } } },
  });

  const s2 = await prisma.user.create({
    data: {
      name:     'Anjali Singh',
      email:    'anjali@college.edu',
      password: await hash('student123'),
      role:     'student',
      student: {
        create: {
          dob: '2002-11-20', gender: 'Female',
          parentName: 'Suresh Singh', category: 'OBC',
          studentMobile: '9812345678', parentMobile: '9011223344',
          permanentAddress: 'Lucknow', currentAddress: 'Noida',
          course: 'B.Tech', branch: 'IT',
          admissionType: 'Regular', admissionDate: '2020-08-01', session: '2020-24',
          cgpa: 9.1,
          education: {
            create: [
              { type: 'tenth',   board: 'UP Board', percentage: '90%', year: '2018' },
              { type: 'twelfth', board: 'UP Board', percentage: '92%', year: '2020' },
            ],
          },
          skills: {
            create: [
              { skill: 'Java' }, { skill: 'Spring Boot' }, { skill: 'SQL' }, { skill: 'React' },
            ],
          },
        },
      },
    },
    include: { student: { include: { education: true, skills: true } } },
  });
  console.log('🎓 Students:', s1.email, '|', s2.email);

  // ── Jobs ──────────────────────────────────────────────────────────────────
  const job1 = await prisma.job.create({
    data: {
      role: 'Software Engineer Intern', company: 'Google India', logo: '🔵',
      type: 'Internship', location: 'Bangalore',
      ctc: '₹80,000/month', stipend: '₹80,000/month',
      minCGPA: 8.0, deadline: '2026-04-15', status: 'Open',
      description: 'Join Google India as a Software Engineering Intern.',
      postedById: hr.id,
      branches: { create: [{ branch: 'CSE' }, { branch: 'IT' }] },
      skills:   { create: [{ skill: 'Python' }, { skill: 'SQL' }] },
    },
    include: { branches: true, skills: true },
  });

  const job2 = await prisma.job.create({
    data: {
      role: 'Backend Developer', company: 'Microsoft', logo: '🟦',
      type: 'FullTime', location: 'Hyderabad',
      ctc: '₹18 LPA', minCGPA: 7.5,
      deadline: '2026-05-01', status: 'Open',
      description: 'Build scalable backend services for Azure.',
      postedById: hr.id,
      branches: { create: [{ branch: 'CSE' }, { branch: 'IT' }, { branch: 'ECE' }] },
      skills:   { create: [{ skill: 'Java' }, { skill: 'Spring Boot' }, { skill: 'SQL' }] },
    },
    include: { branches: true, skills: true },
  });
  console.log('💼 Jobs:', job1.role, '|', job2.role);

  // ── Sample applications ───────────────────────────────────────────────────
  await prisma.application.create({
    data: {
      studentId: s1.student.id,
      jobId:     job1.id,
      status:    'Shortlisted',
    },
  });
  await prisma.application.create({
    data: {
      studentId: s2.student.id,
      jobId:     job1.id,
      status:    'Applied',
    },
  });
  console.log('📋 Applications created');

  // ── Drive ─────────────────────────────────────────────────────────────────
  await prisma.drive.create({
    data: {
      company: 'Google India', role: 'Software Engineer Intern', logo: '🔵',
      type: 'Internship', ctc: '₹80,000/month', minCGPA: 8.0,
      deadline: '2026-04-15', status: 'Active',
      description: 'Google campus hiring drive for Summer 2026.',
      createdById: admin.id,
      branches: { create: [{ branch: 'CSE' }, { branch: 'IT' }] },
      skills:   { create: [{ skill: 'Python' }, { skill: 'SQL' }] },
    },
  });
  console.log('🏁 Drive created');

  // ── Event ─────────────────────────────────────────────────────────────────
  await prisma.event.create({
    data: {
      title: 'Google Mass Hiring Drive 2026', type: 'Mass Hiring',
      date: '2026-04-20', time: '10:00 AM',
      venue: 'Main Auditorium', totalSeats: 200,
      departments: 'CSE, IT, ECE',
      description: 'Google India campus hiring — bring your resume!',
      company: 'Google India', logo: '🔵',
      createdById: hr.id,
    },
  });
  console.log('📅 Event created');

  // ── Company ───────────────────────────────────────────────────────────────
  await prisma.company.create({
    data: {
      name: 'Google India', logo: '🔵', industry: 'Technology',
      location: 'Bangalore', website: 'https://careers.google.com',
      description: 'Google LLC — technology company.',
      contactName: 'Priya Sharma', contactEmail: 'hr@google.com',
      contactPhone: '9988776655', status: 'Active',
    },
  });
  console.log('🏢 Company created');

  // ── Notification ──────────────────────────────────────────────────────────
  await prisma.notification.create({
    data: {
      title:    'Google Drive registrations open!',
      message:  'Apply before April 15 for Google India campus hiring.',
      type:     'info',
      forRoles: ['student'],
      createdById: admin.id,
    },
  });
  console.log('🔔 Notification created');

  console.log('\n✅ Seed complete!\n');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('Login credentials:');
  console.log('  Admin   → admin@placemate.com  / admin123');
  console.log('  HR      → hr@google.com        / hr123456');
  console.log('  Student → rahul@college.edu    / student123');
  console.log('  Student → anjali@college.edu   / student123');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
}

main()
  .catch((e) => { console.error('❌ Seed failed:', e); process.exit(1); })
  .finally(() => prisma.$disconnect());
