'use strict';

/**
 * Multipart handling for /upload (field name "file", as in the Lumen controller).
 * Files are kept in memory (max UPLOAD_MAX_FILE_SIZE_MB), validated by content, then written
 * by fileStorageService. Other form fields are merged into req.input ($request->all()).
 */
const multer = require('multer');
const config = require('../config/environment');

const uploader = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.uploads.maxFileSizeBytes, files: 1, fields: 50 },
});

function singleFile(field) {
  const mw = uploader.single(field);
  return (req, res, next) =>
    mw(req, res, (err) => {
      if (err) return next(err);
      req.input = { ...(req.input || {}), ...(req.body || {}) };
      return next();
    });
}

module.exports = { singleFile };
