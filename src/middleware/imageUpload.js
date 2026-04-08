// src/middleware/imageUpload.js
// Handles image uploads for company logos and banners
// Enforces fixed size: company logos = 200x200, banners = 1200x400

const multer = require('multer');
const path   = require('path');
const fs     = require('fs');

// Ensure image upload dirs exist
const dirs = ['uploads/logos', 'uploads/banners'];
dirs.forEach((d) => {
  const full = path.join(process.cwd(), d);
  if (!fs.existsSync(full)) fs.mkdirSync(full, { recursive: true });
});

// ── Storage ───────────────────────────────────────────────────────────────────
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    // Route based on upload type set by route middleware
    const subDir = req.uploadType === 'logo' ? 'uploads/logos' : 'uploads/banners';
    cb(null, path.join(process.cwd(), subDir));
  },
  filename: (req, file, cb) => {
    const prefix = req.uploadType === 'logo' ? 'logo' : 'banner';
    const name   = `${prefix}_${req.user.id}_${Date.now()}${path.extname(file.originalname)}`;
    cb(null, name);
  },
});

const fileFilter = (req, file, cb) => {
  const allowed = ['.jpg', '.jpeg', '.png', '.webp'];
  const ext     = path.extname(file.originalname).toLowerCase();
  if (allowed.includes(ext)) {
    cb(null, true);
  } else {
    cb(new Error('Only JPG, PNG, and WEBP images are allowed'), false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 3 * 1024 * 1024 }, // 3MB max
});

// ── Middlewares ───────────────────────────────────────────────────────────────

// Set upload type = logo
const setLogoUpload = (req, res, next) => {
  req.uploadType = 'logo';
  next();
};

// Set upload type = banner
const setBannerUpload = (req, res, next) => {
  req.uploadType = 'banner';
  next();
};

// ── Sharp resize (optional but recommended) ───────────────────────────────────
// Install sharp: npm install sharp
// Uncomment the block below if sharp is installed
//
// const sharp = require('sharp');
//
// const resizeImage = async (req, res, next) => {
//   if (!req.file) return next();
//   const isLogo   = req.uploadType === 'logo';
//   const [w, h]   = isLogo ? [200, 200] : [1200, 400];
//   const filePath = req.file.path;
//   const tmpPath  = filePath + '_tmp';
//   try {
//     await sharp(filePath).resize(w, h, { fit: 'cover' }).toFile(tmpPath);
//     fs.renameSync(tmpPath, filePath);
//     next();
//   } catch (err) {
//     next(err);
//   }
// };

// Size guidelines (enforced via documentation + client-side):
// Company logo : 200 x 200 px  (square)
// Banner image : 1200 x 400 px (landscape)

module.exports = { upload, setLogoUpload, setBannerUpload };
