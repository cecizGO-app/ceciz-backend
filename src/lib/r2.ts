import {
	GetObjectCommand,
	PutObjectCommand,
	S3Client,
} from "@aws-sdk/client-s3";

const R2_ACCOUNT_ID = process.env.R2_ACCOUNT_ID;
const R2_ACCESS_KEY_ID = process.env.R2_ACCESS_KEY_ID;
const R2_SECRET_ACCESS_KEY = process.env.R2_SECRET_ACCESS_KEY;
const R2_BUCKET_NAME = process.env.R2_BUCKET_NAME || "ceciz-storage";
const R2_PUBLIC_URL = process.env.R2_PUBLIC_URL;

export const s3Client = new S3Client({
	region: "auto",
	...(R2_ACCOUNT_ID && {
		endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
	}),
	credentials: {
		accessKeyId: R2_ACCESS_KEY_ID || "",
		secretAccessKey: R2_SECRET_ACCESS_KEY || "",
	},
});

export const isR2Configured = Boolean(
	R2_ACCOUNT_ID && R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY,
);

export interface UploadOptions {
	fileBuffer: Buffer;
	fileName: string;
	mimeType: string;
	folder?: string;
}

export function uploadToR2(options: UploadOptions): Promise<string>;
export function uploadToR2(
	fileBuffer: Buffer,
	key: string,
	mimeType: string,
): Promise<string>;
export async function uploadToR2(
	optionsOrBuffer: UploadOptions | Buffer,
	keyOrFileName?: string,
	mimeType?: string,
): Promise<string> {
	if (!isR2Configured) {
		throw new Error(
			"Cloudflare R2 belum dikonfigurasi. Mohon isi R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, dan R2_SECRET_ACCESS_KEY di file .env",
		);
	}

	let key: string;
	let buffer: Buffer;
	let contentType: string;

	if (Buffer.isBuffer(optionsOrBuffer)) {
		buffer = optionsOrBuffer;
		key = keyOrFileName ?? `uploads/${Date.now()}`;
		contentType = mimeType ?? "application/octet-stream";
	} else {
		const {
			fileBuffer,
			fileName,
			mimeType: type,
			folder = "payments",
		} = optionsOrBuffer;
		buffer = fileBuffer;
		const cleanFileName = fileName.replace(/[^a-zA-Z0-9.-]/g, "_");
		key = `${folder}/${Date.now()}-${cleanFileName}`;
		contentType = type;
	}

	await s3Client.send(
		new PutObjectCommand({
			Bucket: R2_BUCKET_NAME,
			Key: key,
			Body: buffer,
			ContentType: contentType,
		}),
	);

	if (R2_PUBLIC_URL) {
		const baseUrl = R2_PUBLIC_URL.replace(/\/$/, "");
		return `${baseUrl}/${key}`;
	}

	return `https://${R2_BUCKET_NAME}.${R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${key}`;
}

export async function getFromR2(key: string) {
	if (!isR2Configured) {
		throw new Error(
			"Cloudflare R2 belum dikonfigurasi. Mohon isi R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, dan R2_SECRET_ACCESS_KEY di file .env",
		);
	}

	const response = await s3Client.send(
		new GetObjectCommand({
			Bucket: R2_BUCKET_NAME,
			Key: key,
		}),
	);

	return {
		body: response.Body,
		contentType: response.ContentType || "application/octet-stream",
		contentLength: response.ContentLength,
	};
}

/**
 * Rewrites legacy `pub-*.r2.dev` URLs to `R2_PUBLIC_URL` when configured,
 * so existing DB records are served through the backend storage proxy.
 */
export function normalizeR2Url(url: string | null): string | null {
	if (!url || !R2_PUBLIC_URL) return url;
	const baseUrl = R2_PUBLIC_URL.replace(/\/$/, "");
	return url.replace(/^https:\/\/pub-[^/]+\.r2\.dev/, baseUrl);
}
