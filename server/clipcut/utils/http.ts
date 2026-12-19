import type { NextFunction, Request, Response } from "express";
import { ZodError, type ZodType } from "zod";

export class AppError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
  }
}

export function kirimJson(res: Response, status: number, payload: unknown): void {
  res.setHeader("Cache-Control", "no-store");
  res.status(status).json(payload);
}

export function getQueryString(val: unknown): string | null {
  if (typeof val === "string") return val;
  if (Array.isArray(val) && typeof val[0] === "string") return val[0];
  return null;
}

export function parseWithSchema<T>(schema: ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    const first = result.error.issues[0];
    const loc = first?.path?.length ? `${first.path.join(".")}: ` : "";
    throw new AppError(`Validasi gagal (${loc}${first?.message || "input tidak valid"})`, 400);
  }
  return result.data;
}

export type AsyncRouteHandler = (
  req: Request,
  res: Response,
  next: NextFunction
) => Promise<void> | void;

export function asyncHandler(fn: AsyncRouteHandler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function apiErrorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  if (err instanceof AppError) {
    kirimJson(res, err.statusCode, { error: err.message });
    return;
  }
  if (err instanceof ZodError) {
    const first = err.issues[0];
    kirimJson(res, 400, { error: first?.message || "Data permintaan tidak valid." });
    return;
  }
  const anyErr = err as any;
  const msg = String(anyErr?.message || err || "Terjadi kesalahan pada server.");
  if (
    anyErr?.code === "FFMPEG_NOT_AVAILABLE" ||
    /FFMPEG_NOT_AVAILABLE|spawn\s+(?:ffmpeg|ffprobe)\s+ENOENT/i.test(msg)
  ) {
    kirimJson(res, 503, { error: msg, code: "FFMPEG_NOT_AVAILABLE" });
    return;
  }
  const isNotFound = /tidak ditemukan/i.test(msg);
  kirimJson(res, isNotFound ? 404 : 400, { error: msg });
}
