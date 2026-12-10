import { Readable } from "node:stream";
import { type Router as ExpressRouter, Router } from "express";
import { getFromR2 } from "@/lib/r2";

const router: ExpressRouter = Router();

router.get("/api/v1/storage/*key", async (req, res, next) => {
	try {
		const rawKey = (req.params as { key?: string | string[] }).key;
		const key = Array.isArray(rawKey) ? rawKey.join("/") : rawKey;

		if (!key) {
			res.status(400).json({ error: "Storage key is required" });
			return;
		}

		const { body, contentType, contentLength } = await getFromR2(key);
		if (!body) {
			res.status(404).json({ error: "File not found" });
			return;
		}

		res.setHeader("Content-Type", contentType);
		if (contentLength !== undefined) {
			res.setHeader("Content-Length", String(contentLength));
		}
		res.setHeader("Cache-Control", "public, max-age=31536000, immutable");

		if (body instanceof Readable) {
			body.pipe(res);
			return;
		}

		const bytes = await body.transformToByteArray();
		res.send(Buffer.from(bytes));
	} catch (error) {
		const err = error as { name?: string; $metadata?: { httpStatusCode?: number } };
		if (err.name === "NoSuchKey" || err.$metadata?.httpStatusCode === 404) {
			res.status(404).json({ error: "File not found" });
			return;
		}
		next(error);
	}
});

export { router as storageRouter };
export default router;
