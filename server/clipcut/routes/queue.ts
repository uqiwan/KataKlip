import { Router, type Request, type Response } from "express";
import { z } from "zod";
import {
  clearFinishedJobs,
  enqueueCampaignVideos,
  enqueueQueueJobs,
  getQueueState,
  moveQueueJob,
  pauseQueueAfterCurrent,
  removeOrSkipQueueJob,
  retryFailedJobs,
  retryQueueJob,
  setAntiSleepEnabled,
  startOrResumeQueue,
  subscribeQueue,
} from "../queue_worker.ts";
import type { QueueMode } from "../types.ts";
import { asyncHandler, kirimJson, parseWithSchema } from "../utils/http.ts";

const qualityOverrideSchema = z.enum(["cepat_720p", "standar_1080p", "tinggi_1080p"]).optional();
// Diterima demi klien lama; nilai apa pun dinormalisasi ke "baru"
// di queue_worker (perencana baru satu-satunya, Gelombang 16).
const mesinPerencanaSchema = z.enum(["lama", "baru"]).optional();

const enqueueSchema = z.object({
  mode: z.enum(["full_auto", "auto_draft", "render_only", "reroll_auto"]).optional(),
  auto_start: z.boolean().optional(),
  prioritize: z.boolean().optional(),
  quality_override: qualityOverrideSchema,
  mesin_perencana: mesinPerencanaSchema,
  campaign_id: z.string().optional(),
  video_ids: z.array(z.string()).nullable().optional(),
  allow_preflight_override: z.boolean().optional(),
  items: z
    .array(
      z.object({
        proyek_key: z.string().min(1),
        campaign_id: z.string().optional(),
        campaign_title: z.string().optional(),
        video_id: z.string().optional(),
        video_title: z.string().optional(),
        mode: z.enum(["full_auto", "auto_draft", "render_only", "reroll_auto"]).optional(),
        quality_override: qualityOverrideSchema,
        mesin_perencana: mesinPerencanaSchema,
      })
    )
    .optional(),
});

const antiSleepSchema = z.object({
  enabled: z.boolean(),
});

const moveSchema = z.object({
  direction: z.enum(["up", "down", "top"]).default("down"),
});

export function createQueueRouter(): Router {
  const router = Router();

  router.get("/api/clipcut/queue", (_req: Request, res: Response) => {
    kirimJson(res, 200, getQueueState());
  });

  router.get("/api/clipcut/queue/stream", (req: Request, res: Response) => {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    const send = (payload: unknown) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };
    send(getQueueState());
    const unsub = subscribeQueue((st) => send(st));
    const hb = setInterval(() => {
      if (!res.writableEnded) {
        res.write(": ping\n\n");
      }
    }, 8000);
    req.on("close", () => {
      clearInterval(hb);
      unsub();
    });
  });

  router.post(
    "/api/clipcut/queue/enqueue",
    asyncHandler((req: Request, res: Response) => {
      const body = parseWithSchema(enqueueSchema, req.body || {});
      const mode: QueueMode = body.mode || "full_auto";
      const autoStart = body.auto_start !== false;
      const prioritize = Boolean(body.prioritize);

      if (body.campaign_id) {
        const videoIds = body.video_ids ?? null;
        try {
          const r = enqueueCampaignVideos(
            body.campaign_id,
            mode,
            videoIds,
            autoStart,
            prioritize,
            body.quality_override ?? null,
            Boolean(body.allow_preflight_override),
            body.mesin_perencana ?? null
          );
          kirimJson(res, 202, r);
        } catch (err: any) {
          kirimJson(res, 400, { error: err?.message || "Pre-flight gate memblokir antrean." });
        }
        return;
      }

      const items = body.items || [];
      const r = enqueueQueueJobs(
        items.map((x) => ({
          proyek_key: x.proyek_key,
          campaign_id: x.campaign_id,
          campaign_title: x.campaign_title,
          video_id: x.video_id,
          video_title: x.video_title,
          mode: x.mode || mode,
          quality_override: x.quality_override ?? body.quality_override ?? null,
          mesin_perencana: x.mesin_perencana ?? body.mesin_perencana ?? null,
        })),
        autoStart,
        prioritize
      );
      kirimJson(res, 202, r);
    })
  );

  router.post("/api/clipcut/queue/start", (_req: Request, res: Response) => {
    kirimJson(res, 200, startOrResumeQueue());
  });

  router.post("/api/clipcut/queue/pause", (_req: Request, res: Response) => {
    kirimJson(res, 200, pauseQueueAfterCurrent());
  });

  router.post("/api/clipcut/queue/retry", (_req: Request, res: Response) => {
    kirimJson(res, 200, retryFailedJobs(true));
  });

  router.post("/api/clipcut/queue/clear", (_req: Request, res: Response) => {
    kirimJson(res, 200, clearFinishedJobs());
  });

  router.post(
    "/api/clipcut/queue/anti-sleep",
    asyncHandler((req: Request, res: Response) => {
      const body = parseWithSchema(antiSleepSchema, req.body || {});
      kirimJson(res, 200, setAntiSleepEnabled(body.enabled));
    })
  );

  router.post(
    "/api/clipcut/queue/jobs/:jobId/retry",
    asyncHandler((req: Request, res: Response) => {
      const jobId = String(req.params.jobId || "");
      kirimJson(res, 200, retryQueueJob(jobId, true));
    })
  );

  router.post(
    "/api/clipcut/queue/jobs/:jobId/move",
    asyncHandler((req: Request, res: Response) => {
      const jobId = String(req.params.jobId || "");
      const body = parseWithSchema(moveSchema, req.body || {});
      kirimJson(res, 200, moveQueueJob(jobId, body.direction));
    })
  );

  router.delete(
    "/api/clipcut/queue/jobs/:jobId",
    asyncHandler((req: Request, res: Response) => {
      const jobId = String(req.params.jobId || "");
      kirimJson(res, 200, removeOrSkipQueueJob(jobId));
    })
  );

  return router;
}
