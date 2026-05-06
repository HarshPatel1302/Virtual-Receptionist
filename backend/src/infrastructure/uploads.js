const fs = require("fs");
const path = require("path");
const multer = require("multer");

/**
 * Build a multer disk storage configured to write into `backend/src/public/uploads/`,
 * preserving the existing on-disk layout.
 */
function createUploadMiddleware() {
  const uploadDir = path.join(__dirname, "..", "public", "uploads");
  if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
  }

  const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadDir),
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname) || ".jpg";
      cb(null, `visitor_${Date.now()}${ext}`);
    },
  });

  return { upload: multer({ storage }), uploadDir };
}

module.exports = { createUploadMiddleware };
