import multer from "multer";
import { AppError } from "@/lib/errors";

const ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
const storage = multer.memoryStorage();

export const uploadImage = multer({
	storage,
	limits: {
		fileSize: 10 * 1024 * 1024, // 10MB
	},
	fileFilter: (_req, file, cb) => {
		if (ALLOWED_MIME_TYPES.includes(file.mimetype as never)) {
			cb(null, true);
		} else {
			cb(
				new AppError(
					400,
					"UPLOAD_INVALID_MIME",
					"Format file tidak didukung. Harap unggah file gambar (JPG, PNG, WEBP)",
				),
			);
		}
	},
});
