// src/services/resumeParser.js
// ─────────────────────────────────────────────────────────────────────────────
// Pure custom resume parser — NO AI, NO external API
// Works 100% with your own regex + keyword matching + scoring logic
// Only PDF files supported
// ─────────────────────────────────────────────────────────────────────────────

// ══════════════════════════════════════════════════════════════════════════════
// MASTER KEYWORD LISTS
// ══════════════════════════════════════════════════════════════════════════════

const TECH_SKILLS = [
  'javascript','python','java','c++','c#','typescript','kotlin','swift','go',
  'rust','ruby','php','scala','r','matlab','dart','perl','bash','shell',
  'html','css','react','reactjs','react.js','angular','angularjs','vue','vuejs',
  'vue.js','next.js','nextjs','nuxt','svelte','jquery','bootstrap','tailwind',
  'sass','scss','webpack','vite','redux','zustand','graphql','apollo',
  'node.js','nodejs','express','expressjs','django','flask','fastapi',
  'spring','spring boot','springboot','laravel','rails','asp.net','.net',
  'nestjs','nest.js','fastify',
  'react native','flutter','android','ios','xamarin','ionic','expo',
  'sql','mysql','postgresql','postgres','mongodb','redis','sqlite',
  'oracle','cassandra','dynamodb','firebase','supabase','prisma',
  'sequelize','mongoose','typeorm','elasticsearch',
  'aws','azure','gcp','google cloud','docker','kubernetes','k8s',
  'jenkins','ci/cd','github actions','gitlab ci','terraform','ansible',
  'linux','nginx','apache','heroku','vercel','netlify','cloudflare',
  'machine learning','deep learning','tensorflow','pytorch','keras',
  'scikit-learn','sklearn','pandas','numpy','matplotlib','seaborn',
  'opencv','nlp','computer vision','data science','data analysis',
  'tableau','power bi','jupyter','hadoop','spark','airflow',
  'git','github','gitlab','bitbucket','jira','figma','postman','swagger',
  'rest api','restful','microservices','agile','scrum',
  'jest','mocha','selenium','cypress','pytest','unit testing',
  'cybersecurity','ethical hacking','penetration testing','jwt','oauth',
];

const SOFT_SKILLS = [
  'leadership','communication','teamwork','problem solving','time management',
  'critical thinking','adaptability','creativity','project management',
  'presentation','analytical','collaboration',
];

const SECTION_KEYWORDS = {
  education:      ['education','academic','qualification','degree','university','college','school','institute','b.tech','b.e','m.tech','bca','mca','bsc','msc','10th','12th','hsc','ssc'],
  experience:     ['experience','internship','work experience','employment','professional experience','training','industrial training','apprenticeship'],
  projects:       ['project','projects','personal projects','academic projects','major project','minor project','capstone','portfolio'],
  skills:         ['skills','technical skills','technologies','tools','competencies','expertise','proficiency','stack','languages'],
  summary:        ['summary','objective','profile','about','introduction','overview','career objective'],
  certifications: ['certification','certificate','certified','award','achievement','course','mooc','udemy','coursera','nptel'],
};

const TIER1_COLLEGES = ['iit','iim','bits','nit','iiit','iiser','aiims'];
const TIER2_COLLEGES = ['vit','manipal','srm','amity','thapar','pec','dtu','nsit','coep','vjti','kle','pes','reva'];

// ══════════════════════════════════════════════════════════════════════════════
// TEXT HELPERS
// ══════════════════════════════════════════════════════════════════════════════

function cleanText(raw) {
  return raw
    .replace(/\r\n/g,'\n').replace(/\r/g,'\n')
    .replace(/\t/g,' ').replace(/ {2,}/g,' ')
    .replace(/\n{3,}/g,'\n\n').trim();
}

function splitIntoSections(text) {
  const lines = text.split('\n');
  const sections = { full: text.toLowerCase(), education:'', experience:'', projects:'', skills:'', summary:'', certifications:'', other:'' };
  let current = 'other';
  for (const line of lines) {
    const lower = line.toLowerCase().trim();
    if (lower.length > 0 && lower.length < 60) {
      let matched = false;
      for (const [sec, kws] of Object.entries(SECTION_KEYWORDS)) {
        if (kws.some(kw => lower.includes(kw))) { current = sec; matched = true; break; }
      }
      if (!matched) sections[current] += line + '\n';
    } else {
      sections[current] += line + '\n';
    }
  }
  return sections;
}

// ══════════════════════════════════════════════════════════════════════════════
// EXTRACTORS
// ══════════════════════════════════════════════════════════════════════════════

function extractSkills(text) {
  const lower = text.toLowerCase();
  const technical = [], soft = [];
  for (const skill of TECH_SKILLS) {
    const escaped = skill.replace(/[.+*?^${}()|[\]\\]/g,'\\$&').replace(/\s+/g,'\\s+');
    if (new RegExp(`(?<![a-z])${escaped}(?![a-z])`,'i').test(lower)) {
      technical.push(normalizeSkill(skill));
    }
  }
  for (const skill of SOFT_SKILLS) {
    if (lower.includes(skill)) soft.push(skill.charAt(0).toUpperCase()+skill.slice(1));
  }
  return { technical:[...new Set(technical)], soft:[...new Set(soft)] };
}

function normalizeSkill(skill) {
  const map = {
    'javascript':'JavaScript','typescript':'TypeScript','python':'Python',
    'java':'Java','c++':'C++','c#':'C#','react':'React','reactjs':'React',
    'react.js':'React','angular':'Angular','vue':'Vue.js','vuejs':'Vue.js',
    'node.js':'Node.js','nodejs':'Node.js','express':'Express.js','expressjs':'Express.js',
    'next.js':'Next.js','nextjs':'Next.js','spring boot':'Spring Boot',
    'springboot':'Spring Boot','postgresql':'PostgreSQL','postgres':'PostgreSQL',
    'mongodb':'MongoDB','mysql':'MySQL','redis':'Redis','docker':'Docker',
    'kubernetes':'Kubernetes','aws':'AWS','gcp':'GCP','azure':'Azure',
    'git':'Git','github':'GitHub','machine learning':'Machine Learning',
    'deep learning':'Deep Learning','tensorflow':'TensorFlow','pytorch':'PyTorch',
    'react native':'React Native','flutter':'Flutter','rest api':'REST API',
    'restful':'RESTful API','ci/cd':'CI/CD','graphql':'GraphQL',
    'scikit-learn':'Scikit-learn','sklearn':'Scikit-learn',
  };
  return map[skill.toLowerCase()] || skill.charAt(0).toUpperCase()+skill.slice(1);
}

function extractExperiences(expText) {
  if (!expText || expText.trim().length < 10) return [];
  const lines = expText.split('\n').map(l=>l.trim()).filter(Boolean);
  const rolePat = /\b(intern|developer|engineer|analyst|manager|designer|consultant|trainee|lead|architect|associate|executive|programmer)\b/i;
  const datePat = /(\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*\d{4}|\b\d{4}\b)/gi;
  const currPat = /\b(present|current|ongoing|till date)\b/i;
  const exps = []; let cur = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (rolePat.test(line) && line.length < 120) {
      if (cur) exps.push(cur);
      const dates = line.match(datePat) || [];
      const isCurrent = currPat.test(line);
      cur = {
        role: line.replace(datePat,'').replace(/[|•–—-]+/g,'').trim(),
        company: lines[i+1]&&lines[i+1].length<80 ? lines[i+1].trim() : null,
        startDate: dates[0]||null,
        endDate: isCurrent ? 'Present' : (dates[1]||null),
        isCurrent,
        description:'',
      };
    } else if (cur && line.length > 20) {
      cur.description += line + ' ';
    }
  }
  if (cur) exps.push(cur);
  return exps.slice(0,5).map(e=>({...e, description:(e.description||'').trim().slice(0,300)||null}));
}

function extractProjects(projText) {
  if (!projText || projText.trim().length < 10) return [];
  const lines = projText.split('\n').map(l=>l.trim()).filter(Boolean);
  const urlPat  = /https?:\/\/[^\s]+/i;
  const techPat = /(?:tech(?:nology|nologies|stack)?|built with|tools?|using|stack)[\s:–—]+([^\n.]+)/i;
  const projs = []; let cur = null;
  for (const line of lines) {
    if (line.length>3 && line.length<100 && !line.startsWith('•') && !line.startsWith('-') && !line.startsWith('*')) {
      if (cur) projs.push(cur);
      cur = { title:line, description:'', techStack:null, link:null, duration:null };
    } else if (cur) {
      const url = line.match(urlPat); if (url) cur.link = url[0];
      const tech = line.match(techPat); if (tech) cur.techStack = tech[1].trim().slice(0,150);
      const dur = line.match(/\d+\s*(?:weeks?|months?|days?)/i); if (dur) cur.duration = dur[0];
      cur.description += line + ' ';
    }
  }
  if (cur) projs.push(cur);
  return projs.slice(0,8).map(p=>({...p, description:(p.description||'').trim().slice(0,300)||null}));
}

function calcExperienceYears(expText, fullText) {
  const text = (expText+' '+fullText).toLowerCase();
  const pat = /(\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*\d{4})\s*[-–—to]+\s*(\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*\d{4}|\bpresent\b)/gi;
  let totalMonths = 0, m;
  while ((m = pat.exec(text)) !== null) {
    const s = parseDate(m[1]);
    const e = m[2].toLowerCase().includes('present') ? new Date() : parseDate(m[2]);
    if (s && e && e > s) {
      totalMonths += Math.min(Math.max(0, (e.getFullYear()-s.getFullYear())*12+(e.getMonth()-s.getMonth())), 36);
    }
  }
  const explicit = text.match(/(\d+(?:\.\d+)?)\s*(?:\+\s*)?years?\s*(?:of\s+)?(?:experience|exp)/i);
  if (explicit) totalMonths = Math.max(totalMonths, parseFloat(explicit[1])*12);
  return Math.round((totalMonths/12)*10)/10;
}

function parseDate(str) {
  if (!str) return null;
  const months = {jan:0,feb:1,mar:2,apr:3,may:4,jun:5,jul:6,aug:7,sep:8,oct:9,nov:10,dec:11};
  const lower = str.toLowerCase().trim();
  const m = lower.match(/([a-z]+)\.?\s*(\d{4})/);
  if (m) {
    const mo = months[m[1].slice(0,3)];
    const yr = parseInt(m[2]);
    if (mo!==undefined && yr>1990 && yr<=new Date().getFullYear()+1) return new Date(yr,mo,1);
  }
  const yr = lower.match(/^(\d{4})$/);
  if (yr) return new Date(parseInt(yr[1]),0,1);
  return null;
}

function extractAcademicScore(eduText, fullText) {
  const text = (eduText+' '+fullText);
  const cgpa = text.match(/cgpa[\s:]*(\d+(?:\.\d+)?)/i);
  const perc = text.match(/(\d{2,3}(?:\.\d+)?)\s*%/);
  const sgpa = text.match(/sgpa[\s:]*(\d+(?:\.\d+)?)/i);
  if (cgpa) return { type:'cgpa',       value:parseFloat(cgpa[1]), outOf:10 };
  if (sgpa) return { type:'sgpa',       value:parseFloat(sgpa[1]), outOf:10 };
  if (perc) return { type:'percentage', value:parseFloat(perc[1]), outOf:100 };
  return null;
}

function detectCollegeTier(eduText, fullText) {
  const lower = (eduText+' '+fullText).toLowerCase();
  if (TIER1_COLLEGES.some(c=>lower.includes(c))) return 1;
  if (TIER2_COLLEGES.some(c=>lower.includes(c))) return 2;
  return 3;
}

function countCertifications(certText, fullText) {
  const text = (certText+' '+fullText).toLowerCase();
  const m = text.match(/\b(?:certified|certification|certificate|completed|finished)\b/gi);
  return m ? Math.min(m.length, 10) : 0;
}

function hasLinkedIn(text)   { return /linkedin\.com\/in\//.test(text.toLowerCase()) || text.toLowerCase().includes('linkedin'); }
function hasGitHub(text)     { return /github\.com\//.test(text.toLowerCase()) || text.toLowerCase().includes('github'); }
function hasPortfolio(text)  { return /portfolio|personal\s+website/.test(text.toLowerCase()); }
function hasLeetCode(text)   { return /leetcode\.com\//.test(text.toLowerCase()) || text.toLowerCase().includes('leetcode'); }
function hasSummary(sec)     { return sec.summary.trim().length > 30; }
function wordCount(text)     { return text.split(/\s+/).filter(Boolean).length; }

// ══════════════════════════════════════════════════════════════════════════════
// SCORING ENGINE (Total = 100 points)
// ══════════════════════════════════════════════════════════════════════════════

// Skills: max 30 pts
function scoreSkills(skills) {
  const n = skills.technical.length;
  let s = n>=16 ? 27 : n>=11 ? 22 : n>=6 ? 15 : n>=3 ? 8 : n*2;
  if (skills.soft.length >= 3) s += 2;
  else if (skills.soft.length >= 1) s += 1;
  const hasFE = skills.technical.some(x=>['React','Angular','Vue.js','HTML','CSS','JavaScript'].includes(x));
  const hasBE = skills.technical.some(x=>['Node.js','Python','Java','Spring Boot','Django','Express.js'].includes(x));
  if (hasFE && hasBE) s += 1;
  return Math.min(30, s);
}

// Education: max 20 pts
function scoreEducation(acScore, tier, certs) {
  let s = 0;
  if (acScore) {
    const norm = acScore.outOf===10 ? acScore.value : acScore.value/10;
    s += norm>=9.0 ? 12 : norm>=8.5 ? 10 : norm>=8.0 ? 8 : norm>=7.5 ? 6 : norm>=7.0 ? 4 : norm>=6.0 ? 2 : 1;
  } else { s += 2; }
  s += tier===1 ? 5 : tier===2 ? 3 : 1;
  s += certs>=3 ? 3 : certs>=1 ? 2 : 0;
  return Math.min(20, s);
}

// Experience: max 20 pts
function scoreExperience(exps, yrs) {
  const n = exps.length;
  let s = n>=3 ? 10 : n>=2 ? 7 : n===1 ? 4 : 0;
  s += yrs>=2 ? 10 : yrs>=1 ? 7 : yrs>=0.5 ? 4 : yrs>=0.25 ? 2 : 0;
  return Math.min(20, s);
}

// Projects: max 20 pts
function scoreProjects(projs) {
  const n = projs.length;
  let s = n>=5 ? 10 : n>=3 ? 7 : n>=2 ? 5 : n===1 ? 3 : 0;
  const withStack = projs.filter(p=>p.techStack).length;
  s += withStack>=3 ? 5 : withStack>=1 ? 3 : 0;
  const withLinks = projs.filter(p=>p.link).length;
  s += withLinks>=2 ? 5 : withLinks>=1 ? 3 : 0;
  return Math.min(20, s);
}

// Presentation: max 10 pts
function scorePresentation(sections, text, wc) {
  let s = 0;
  if (hasSummary(sections))                  s += 2;
  if (hasLinkedIn(text))                     s += 2;
  if (hasGitHub(text))                       s += 2;
  if (hasPortfolio(text)||hasLeetCode(text)) s += 1;
  if (wc>=300 && wc<=900)       s += 2;
  else if (wc>=150 || wc>900)   s += 1;
  if (/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(text)) s += 1;
  return Math.min(10, s);
}

// ══════════════════════════════════════════════════════════════════════════════
// FEEDBACK GENERATOR
// ══════════════════════════════════════════════════════════════════════════════

function generateFeedback(data, text, sections) {
  const strengths=[], improvements=[], tips=[];
  const { skills, experiences, projects, experienceYears, academicScore, certCount, wc } = data;

  // Strengths
  if (skills.technical.length>=10) strengths.push(`Strong skill set with ${skills.technical.length} technical skills`);
  else if (skills.technical.length>=5) strengths.push(`Good technical foundation with ${skills.technical.length} skills`);
  if (projects.length>=3) strengths.push(`Strong project portfolio with ${projects.length} projects`);
  else if (projects.length>=1) strengths.push('Project experience demonstrates practical skills');
  if (experienceYears>=1) strengths.push(`${experienceYears} years of work/internship experience`);
  else if (experiences.length>0) strengths.push('Internship experience shows real-world exposure');
  if (hasGitHub(text))   strengths.push('GitHub profile linked — recruiters can verify your work');
  if (hasLinkedIn(text)) strengths.push('LinkedIn profile present — good for recruiter discovery');
  if (academicScore && academicScore.value>=8.0) strengths.push(`Strong academics: ${academicScore.value} ${academicScore.type.toUpperCase()}`);
  if (certCount>=2) strengths.push(`${certCount} certifications show continuous learning`);
  if (strengths.length===0) strengths.push('Resume submitted — keep improving with projects and skills');

  // Improvements
  if (skills.technical.length<5) improvements.push('Too few technical skills — list all tools and languages you know');
  if (projects.length===0) improvements.push('No projects found — projects are the most important section for freshers');
  else if (projects.length<3) improvements.push(`Only ${projects.length} project(s) — aim for at least 3 projects`);
  if (!hasGitHub(text)) improvements.push('GitHub profile missing — recruiters expect to see your code');
  if (!hasLinkedIn(text)) improvements.push('LinkedIn profile not linked — essential for professional networking');
  if (!hasSummary(sections)) improvements.push('Missing professional summary — add a 3-line intro at the top');
  if (wc<200) improvements.push('Resume too short — add more detail to projects and experience');
  if (experiences.length===0) improvements.push('No internship or work experience — try to do at least one internship');
  if (certCount===0) improvements.push('No certifications — free NPTEL/Coursera/Google certifications boost your profile');
  if (academicScore && academicScore.value<7.0) improvements.push('CGPA below 7.0 — many companies have this cutoff, compensate with strong projects');

  // Tips
  if (!hasGitHub(text)) tips.push('Create a GitHub account, upload all your projects, and add the profile link to your resume');
  if (projects.length>0 && projects.filter(p=>p.techStack).length<projects.length) tips.push('For every project write the tech stack used — e.g. "Built with React, Node.js, MongoDB"');
  if (projects.filter(p=>p.link).length===0) tips.push('Add GitHub/live demo links to each project — it proves the project actually works');
  tips.push('Quantify achievements — instead of "improved performance" write "improved page load by 40%"');
  if (!hasSummary(sections)) tips.push('Add 2-3 line objective at top: "Final year CSE student skilled in React and Node.js seeking software roles"');
  if (certCount===0) tips.push('Complete free certifications: NPTEL (IIT), Google Digital Garage, or AWS Cloud Practitioner');
  if (wc>1000) tips.push('Resume too long — keep it to 1 page for freshers. Remove irrelevant info');
  const hasFE = skills.technical.some(x=>['React','Angular','Vue.js','HTML','CSS'].includes(x));
  const hasBE = skills.technical.some(x=>['Node.js','Python','Java','Django','Spring Boot'].includes(x));
  if (hasFE && !hasBE) tips.push('You know frontend — learn Node.js/Express or Python/FastAPI to become full-stack');
  else if (hasBE && !hasFE) tips.push('You know backend — learn React basics to become full-stack and access more job opportunities');
  tips.push('Start every bullet point with an action verb: "Developed", "Built", "Implemented", "Designed", "Optimized"');

  return { strengths:strengths.slice(0,5), improvements:improvements.slice(0,5), tips:tips.slice(0,6) };
}

// ══════════════════════════════════════════════════════════════════════════════
// MAIN EXPORTED FUNCTION
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Parse a resume from raw PDF text — pure code, no AI
 * @param {string} rawText      - Text extracted from PDF by pdf-parse
 * @param {object} profile      - Optional: { branch, course }
 * @returns {object}            - Full analysis result
 */
function parseResume(rawText, profile = {}) {
  if (!rawText || rawText.trim().length < 50) {
    throw new Error('Resume text could not be read. Please upload a text-based PDF (not a scanned image).');
  }

  const text     = cleanText(rawText);
  const sections = splitIntoSections(text);

  // Extract all data
  const skills          = extractSkills(text);
  const experiences     = extractExperiences(sections.experience);
  const projects        = extractProjects(sections.projects);
  const experienceYears = calcExperienceYears(sections.experience, text);
  const academicScore   = extractAcademicScore(sections.education, text);
  const collegeTier     = detectCollegeTier(sections.education, text);
  const certCount       = countCertifications(sections.certifications, text);
  const wc              = wordCount(text);

  // Score everything
  const skillsScore       = scoreSkills(skills);
  const educationScore    = scoreEducation(academicScore, collegeTier, certCount);
  const experienceScore   = scoreExperience(experiences, experienceYears);
  const projectsScore     = scoreProjects(projects);
  const presentationScore = scorePresentation(sections, text, wc);
  const totalScore        = skillsScore + educationScore + experienceScore + projectsScore + presentationScore;

  // Generate feedback
  const feedback = generateFeedback(
    { skills, experiences, projects, experienceYears, academicScore, certCount, wc },
    text, sections
  );

  return {
    totalScore,
    breakdown: { skillsScore, educationScore, experienceScore, projectsScore, presentationScore },
    parsed: {
      skills:         skills.technical,
      softSkills:     skills.soft,
      experienceYears,
      projectCount:   projects.length,
      hasLinkedIn:    hasLinkedIn(text),
      hasGitHub:      hasGitHub(text),
      hasPortfolio:   hasPortfolio(text),
      hasLeetCode:    hasLeetCode(text),
      hasSummary:     hasSummary(sections),
      certCount,
      wordCount:      wc,
      academicScore,
      collegeTier,
      experiences,
      projects,
    },
    feedback,
  };
}

module.exports = { parseResume };
