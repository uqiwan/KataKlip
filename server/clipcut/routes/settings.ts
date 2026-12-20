import { execFile } from "node:child_process";
import { Router, type Request, type Response } from "express";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { resolusiOutputDefault } from "../config.ts";
import {
  computeOptimalFfmpegConcurrency,
  setFfmpegMaxConcurrency,
} from "../ffmpeg.ts";
import { setQueueOutputDir } from "../queue_worker.ts";
import {
  expandAndValidateOutputDir,
  getSession,
  getStudioSettings,
  listLocalDirectories,
  saveSession,
  saveStudioSettings,
} from "../studio_manager.ts";
import {
  asyncHandler,
  getQueryString,
  kirimJson,
  parseWithSchema,
} from "../utils/http.ts";
import { appState, withProjectLock } from "../app_state.ts";

const execFileAsync = promisify(execFile);

const sessionSchema = z.object({
  last_campaign_id: z.string().nullable().optional(),
  last_video_id: z.string().nullable().optional(),
  last_proyek_key: z.string().nullable().optional(),
});

const studioSettingsSchema = z.object({
  reset_dir: z.boolean().optional(),
  output_dir: z.string().optional(),
  output_naming_format: z
    .enum(["id", "order_title", "product_title", "date_product", "hierarchy"])
    .optional(),
  render_quality_preset: z
    .enum(["cepat_720p", "standar_1080p", "tinggi_1080p"])
    .optional(),
  jumlah_worker_render: z.coerce.number().int().min(1).max(4).optional(),
  brand_kit: z.record(z.string(), z.any()).optional(),
});

const outputDirBodySchema = z.object({
  output_dir: z.string().trim().max(1024).nullable().optional(),
  reset: z.boolean().optional(),
});

function detectServerCapabilities() {
  const hasDesktopDisplay = Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
  const localFsPicker =
    process.platform === "darwin" || process.platform === "win32" || hasDesktopDisplay;
  return {
    local_fs_picker: localFsPicker,
    open_local_folder: localFsPicker,
    headless: !localFsPicker,
  };
}

function buildSettingsPayload() {
  const sess = getSession(appState.folderUtama);
  const studioCfg = getStudioSettings(appState.folderUtama);
  const defaultDir = path.resolve(resolusiOutputDefault());
  return {
    output_dir: appState.folderOutput,
    default_output_dir: defaultDir,
    workspace_dir: appState.folderUtama,
    is_custom: Boolean(sess.output_dir),
    is_macos: process.platform === "darwin",
    home_dir: os.homedir(),
    capabilities: detectServerCapabilities(),
    studio_settings: studioCfg,
    presets: [
      { label: "Folder Bawaan (03 Siap Upload)", path: defaultDir },
      {
        label: "Documents / KataKlip",
        path: path.join(os.homedir(), "Documents", "KataKlip", "03 Siap Upload"),
      },
      {
        label: "Desktop / KataKlip_Output",
        path: path.join(os.homedir(), "Desktop", "KataKlip_Output"),
      },
      {
        label: "Downloads / KataKlip_Output",
        path: path.join(os.homedir(), "Downloads", "KataKlip_Output"),
      },
    ],
  };
}

export function createSettingsRouter(): Router {
  const router = Router();

  router.get("/api/clipcut/session", (_req: Request, res: Response) => {
    kirimJson(res, 200, getSession(appState.folderUtama));
  });

  router.post(
    "/api/clipcut/session",
    asyncHandler((req: Request, res: Response) => {
      const body = parseWithSchema(sessionSchema, req.body || {});
      const next = saveSession(
        {
          last_campaign_id: body.last_campaign_id ?? null,
          last_video_id: body.last_video_id ?? null,
          last_proyek_key: body.last_proyek_key ?? null,
        },
        appState.folderUtama
      );
      kirimJson(res, 200, next);
    })
  );

  router.get(
    "/api/clipcut/settings/output-dir",
    asyncHandler((_req: Request, res: Response) => {
      kirimJson(res, 200, buildSettingsPayload());
    })
  );

  router.get(
    "/api/clipcut/settings/studio",
    asyncHandler((_req: Request, res: Response) => {
      kirimJson(res, 200, buildSettingsPayload());
    })
  );

  router.post(
    "/api/clipcut/settings/studio",
    asyncHandler(async (req: Request, res: Response) => {
      const body = parseWithSchema(studioSettingsSchema, req.body || {});
      const result = await withProjectLock("settings", () => {
        const defaultDir = path.resolve(resolusiOutputDefault());
        if (body.reset_dir) {
          fs.mkdirSync(defaultDir, { recursive: true });
          saveSession({ output_dir: null }, appState.folderUtama);
          appState.folderOutput = defaultDir;
          setQueueOutputDir(defaultDir);
        } else if (typeof body.output_dir === "string" && body.output_dir.trim()) {
          const validated = expandAndValidateOutputDir(body.output_dir.trim());
          const isSameAsDefault = validated === defaultDir;
          saveSession(
            { output_dir: isSameAsDefault ? null : validated },
            appState.folderUtama
          );
          appState.folderOutput = validated;
          setQueueOutputDir(validated);
        }

        const nextStudio = saveStudioSettings(
          {
            output_naming_format: body.output_naming_format,
            render_quality_preset: body.render_quality_preset,
            jumlah_worker_render: body.jumlah_worker_render,
            ...(body.brand_kit ? { brand_kit: body.brand_kit as any } : {}),
          },
          appState.folderUtama
        );
        setFfmpegMaxConcurrency(
          computeOptimalFfmpegConcurrency(nextStudio.jumlah_worker_render)
        );

        const sess = getSession(appState.folderUtama);
        return {
          ok: true,
          output_dir: appState.folderOutput,
          default_output_dir: defaultDir,
          is_custom: Boolean(sess.output_dir),
          studio_settings: nextStudio,
        };
      });
      kirimJson(res, 200, result);
    })
  );

  router.post(
    "/api/clipcut/settings/output-dir",
    asyncHandler(async (req: Request, res: Response) => {
      const body = parseWithSchema(outputDirBodySchema, req.body || {});
      const rawDir = typeof body.output_dir === "string" ? body.output_dir.trim() : "";
      const resetToDefault = Boolean(body.reset) || !rawDir;

      const result = await withProjectLock("settings", () => {
        const defaultDir = path.resolve(resolusiOutputDefault());
        if (resetToDefault) {
          fs.mkdirSync(defaultDir, { recursive: true });
          saveSession({ output_dir: null }, appState.folderUtama);
          appState.folderOutput = defaultDir;
          setQueueOutputDir(defaultDir);
          return {
            ok: true,
            output_dir: defaultDir,
            default_output_dir: defaultDir,
            is_custom: false,
          };
        }

        const validated = expandAndValidateOutputDir(rawDir);
        const isSameAsDefault = validated === defaultDir;
        saveSession(
          { output_dir: isSameAsDefault ? null : validated },
          appState.folderUtama
        );
        appState.folderOutput = validated;
        setQueueOutputDir(validated);
        return {
          ok: true,
          output_dir: validated,
          default_output_dir: defaultDir,
          is_custom: !isSameAsDefault,
        };
      });

      kirimJson(res, 200, result);
    })
  );

  router.get(
    "/api/clipcut/settings/directories",
    asyncHandler((req: Request, res: Response) => {
      const requested =
        getQueryString(req.query.path) || appState.folderOutput || os.homedir();
      const listed = listLocalDirectories(requested);
      const defaultDir = path.resolve(resolusiOutputDefault());
      const rawShortcuts = [
        { label: "Folder Output", path: appState.folderOutput },
        { label: "Folder Bawaan", path: defaultDir },
        { label: "Workspace", path: appState.folderUtama },
        { label: "Home", path: os.homedir() },
        { label: "Documents", path: path.join(os.homedir(), "Documents") },
        { label: "Desktop", path: path.join(os.homedir(), "Desktop") },
        { label: "Downloads", path: path.join(os.homedir(), "Downloads") },
        ...(process.platform === "darwin" ? [{ label: "External Drives", path: "/Volumes" }] : []),
      ];
      const seenPaths = new Set<string>();
      const shortcuts = rawShortcuts.filter((s) => {
        if (!s.path || !fs.existsSync(s.path)) return false;
        const abs = path.resolve(s.path);
        if (seenPaths.has(abs)) return false;
        seenPaths.add(abs);
        return true;
      });
      kirimJson(res, 200, { ...listed, shortcuts });
    })
  );

  router.post(
    "/api/clipcut/settings/output-dir/open",
    asyncHandler(async (req: Request, res: Response) => {
      const body = parseWithSchema(outputDirBodySchema, req.body || {});
      const rawDir =
        typeof body.output_dir === "string" && body.output_dir.trim()
          ? body.output_dir.trim()
          : appState.folderOutput;
      const validated = expandAndValidateOutputDir(rawDir);

      if (process.platform === "darwin") {
        await execFileAsync("open", [validated], { timeout: 10000 });
        kirimJson(res, 200, { ok: true, path: validated });
        return;
      }
      if (process.platform === "win32") {
        await execFileAsync("explorer", [validated], { timeout: 10000 });
        kirimJson(res, 200, { ok: true, path: validated });
        return;
      }
      if (process.env.DISPLAY || process.env.WAYLAND_DISPLAY) {
        await execFileAsync("xdg-open", [validated], { timeout: 10000 });
        kirimJson(res, 200, { ok: true, path: validated });
        return;
      }
      kirimJson(res, 200, {
        ok: false,
        headless: true,
        path: validated,
        message: `Lokasi folder aktif di: ${validated}. Membuka jendela folder otomatis tersedia saat dijalankan di MacBook atau PC lokal.`,
      });
    })
  );

  router.post(
    "/api/clipcut/settings/output-dir/browse",
    asyncHandler(async (_req: Request, res: Response) => {
      if (process.platform !== "darwin") {
        kirimJson(res, 200, {
          cancelled: false,
          unsupported_native: true,
          path: null,
        });
        return;
      }
      try {
        const { stdout } = await execFileAsync(
          "osascript",
          [
            "-e",
            'POSIX path of (choose folder with prompt "Pilih Folder Penyimpanan Video Output KataKlip")',
          ],
          { timeout: 60000 }
        );
        const rawPath = String(stdout || "").trim();
        if (!rawPath) {
          kirimJson(res, 200, { cancelled: true, path: null });
          return;
        }
        const cleanPath = rawPath.length > 1 ? rawPath.replace(/\/+$/, "") : rawPath;
        kirimJson(res, 200, { cancelled: false, path: cleanPath });
      } catch (err: any) {
        const msg = String(err?.stderr || err?.message || "");
        if (msg.includes("User canceled") || msg.includes("-128")) {
          kirimJson(res, 200, { cancelled: true, path: null });
          return;
        }
        kirimJson(res, 400, {
          error: "Gagal membuka jendela pemilih folder Finder.",
        });
      }
    })
  );

  return router;
}
