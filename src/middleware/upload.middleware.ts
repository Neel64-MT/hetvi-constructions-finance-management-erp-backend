import multer from 'multer'
import { env } from '../config/env.js'
import { ALLOWED_MIME_TYPES } from '../services/common/fileUpload.service.js'
import { ValidationAppError } from '../shared/exceptions/AppError.js'

const storage = multer.memoryStorage()

function fileFilter(
  _req: Express.Request,
  file: Express.Multer.File,
  cb: multer.FileFilterCallback,
): void {
  if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
    cb(new ValidationAppError('Unsupported file type', [
      { field: 'file', message: `MIME type ${file.mimetype} is not allowed` },
    ]))
    return
  }
  cb(null, true)
}

export const uploadSingle = multer({
  storage,
  limits: { fileSize: env.UPLOAD_MAX_BYTES, files: 1 },
  fileFilter,
}).single('file')
