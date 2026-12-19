import crypto from "node:crypto";
import type { IncomingMessage } from "node:http";
import fs from "node:fs";
import path from "node:path";

/**
 * Write a file atomically via a temporary file in the same directory and rename().
 */
export function atomicWriteFileSync(
  filePath: string,
  data: string | Buffer,
  encoding: BufferEncoding = "utf8"
): void {
  const abs = path.resolve(filePath);
  const dir = path.dirname(abs);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(
    dir,
    `.${path.basename(abs)}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`
  );
  try {
    if (typeof data === "string") {
      fs.writeFileSync(tmpPath, data, encoding);
    } else {
      fs.writeFileSync(tmpPath, data);
    }
    fs.renameSync(tmpPath, abs);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
}

export async function atomicWriteFile(
  filePath: string,
  data: string | Buffer,
  encoding: BufferEncoding = "utf8"
): Promise<void> {
  const abs = path.resolve(filePath);
  const dir = path.dirname(abs);
  await fs.promises.mkdir(dir, { recursive: true });
  const tmpPath = path.join(
    dir,
    `.${path.basename(abs)}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`
  );
  try {
    if (typeof data === "string") {
      await fs.promises.writeFile(tmpPath, data, encoding);
    } else {
      await fs.promises.writeFile(tmpPath, data);
    }
    await fs.promises.rename(tmpPath, abs);
  } catch (err) {
    try {
      await fs.promises.unlink(tmpPath);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
}

export function atomicWriteJsonSync(filePath: string, value: unknown): void {
  atomicWriteFileSync(filePath, JSON.stringify(value, null, 2), "utf8");
}

export async function atomicWriteJson(filePath: string, value: unknown): Promise<void> {
  await atomicWriteFile(filePath, JSON.stringify(value, null, 2), "utf8");
}

/**
 * Stream-based SHA-256 hash calculation to avoid loading large video files into memory.
 */
export function hashFileStream(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    const stream = fs.createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
    stream.on("error", (err) => reject(err));
  });
}

export interface StreamUploadResult {
  tempPath: string;
  sizeBytes: number;
  sha256: string;
}

/**
 * Stream an incoming HTTP upload body directly to disk while computing SHA-256 on the fly.
 * Prevents large (up to 500MB) buffers from exhausting Node heap memory.
 */
export function streamRequestToTempFile(
  req: IncomingMessage,
  destTempPath: string,
  maxBytes: number
): Promise<StreamUploadResult> {
  return new Promise((resolve, reject) => {
    const absDest = path.resolve(destTempPath);
    fs.mkdirSync(path.dirname(absDest), { recursive: true });

    const hash = crypto.createHash("sha256");
    const out = fs.createWriteStream(absDest);
    let total = 0;
    let settled = false;

    const cleanup = () => {
      try {
        out.destroy();
      } catch {
        // ignore
      }
      try {
        if (fs.existsSync(absDest)) fs.unlinkSync(absDest);
      } catch {
        // ignore
      }
    };

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    out.on("error", (err) => fail(err));

    req.on("aborted", () => {
      fail(new Error("Unggahan dibatalkan oleh klien."));
    });

    req.on("error", (err) => fail(err));

    req.on("data", (chunk: Buffer) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        req.destroy();
        fail(new Error(`Ukuran berkas melebihi batas ${Math.round(maxBytes / (1024 * 1024))}MB.`));
        return;
      }
      hash.update(chunk);
      const canContinue = out.write(chunk);
      if (!canContinue) {
        req.pause();
        out.once("drain", () => {
          if (!settled) req.resume();
        });
      }
    });

    req.on("end", () => {
      if (settled) return;
      out.end(() => {
        if (settled) return;
        if (total <= 0) {
          fail(new Error("Berkas unggahan kosong."));
          return;
        }
        settled = true;
        resolve({
          tempPath: absDest,
          sizeBytes: total,
          sha256: hash.digest("hex"),
        });
      });
    });
  });
}

/**
 * Bounded LRU cache backed by Map insertion order.
 */
export class LruCache<K, V> {
  private readonly maxEntries: number;
  private readonly store = new Map<K, V>();

  constructor(maxEntries = 1000) {
    this.maxEntries = Math.max(10, maxEntries);
  }

  has(key: K): boolean {
    return this.store.has(key);
  }

  get(key: K): V | undefined {
    if (!this.store.has(key)) return undefined;
    const val = this.store.get(key) as V;
    this.store.delete(key);
    this.store.set(key, val);
    return val;
  }

  set(key: K, value: V): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, value);
  }

  delete(key: K): boolean {
    return this.store.delete(key);
  }

  get size(): number {
    return this.store.size;
  }
}

/**
 * Per-key asynchronous mutex so mutations on separate campaigns/projects execute concurrently
 * while preserving strict sequential consistency within the same campaign/resource.
 */
export class KeyedMutex {
  private readonly chains = new Map<string, Promise<unknown>>();

  run<T>(key: string, fn: () => Promise<T> | T): Promise<T> {
    const prev = this.chains.get(key) ?? Promise.resolve();
    const next = prev.then(() => fn());
    const marker = next.catch(() => undefined);
    this.chains.set(key, marker);
    marker.finally(() => {
      if (this.chains.get(key) === marker) {
        this.chains.delete(key);
      }
    });
    return next;
  }

  get activeKeyCount(): number {
    return this.chains.size;
  }
}

/**
 * Canonical path confinement guard. Prevents path traversal outside baseDir.
 */
export function assertPathInside(targetPath: string, baseDir: string, label = "Path"): string {
  const absBase = path.resolve(baseDir);
  const absTarget = path.resolve(targetPath);
  if (absTarget !== absBase && !absTarget.startsWith(absBase + path.sep)) {
    throw new Error(`${label} tidak valid atau di luar direktori yang diizinkan.`);
  }
  return absTarget;
}

/**
 * Clean up stale temporary upload files inside _campaigns/<id>/_bank_bahan/_tmp.
 */
export function cleanupStaleTempFiles(wsRoot: string, maxAgeMs = 60 * 60 * 1000): number {
  let removed = 0;
  const campaignsDir = path.join(path.resolve(wsRoot), "_campaigns");
  if (!fs.existsSync(campaignsDir)) return 0;
  const now = Date.now();
  try {
    for (const camp of fs.readdirSync(campaignsDir)) {
      const tmpDir = path.join(campaignsDir, camp, "_bank_bahan", "_tmp");
      if (!fs.existsSync(tmpDir)) continue;
      for (const f of fs.readdirSync(tmpDir)) {
        const fp = path.join(tmpDir, f);
        try {
          const st = fs.statSync(fp);
          if (st.isFile() && now - st.mtimeMs > maxAgeMs) {
            fs.unlinkSync(fp);
            removed++;
          }
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore
  }
  return removed;
}
