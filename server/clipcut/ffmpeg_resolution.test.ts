import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  FfmpegUnavailableError,
  getMediaBinariesStatus,
  isFfmpegEnoentError,
  resolveMediaBinary,
} from "./ffmpeg.ts";

test("resolveMediaBinary locates runnable ffmpeg and ffprobe binaries", () => {
  const ffmpeg = resolveMediaBinary("ffmpeg");
  const ffprobe = resolveMediaBinary("ffprobe");

  assert.ok(ffmpeg.length > 0);
  assert.ok(ffprobe.length > 0);
  assert.equal(fs.existsSync(ffmpeg), true, `Expected ffmpeg binary at ${ffmpeg}`);
  assert.equal(fs.existsSync(ffprobe), true, `Expected ffprobe binary at ${ffprobe}`);
});

test("getMediaBinariesStatus confirms ClipCut media binaries are healthy", async () => {
  const status = await getMediaBinariesStatus(true);
  assert.equal(status.hasFfmpeg, true);
  assert.equal(status.hasFfprobe, true);
  assert.equal(status.supportsClipcut, true);
  assert.ok(status.ffmpegPath);
  assert.ok(status.ffprobePath);
});

test("FfmpegUnavailableError and isFfmpegEnoentError classify ENOENT separately from video corruption", () => {
  const err = new FfmpegUnavailableError("ffmpeg");
  assert.equal(err.code, "FFMPEG_NOT_AVAILABLE");
  assert.equal(err.statusCode, 503);
  assert.equal(isFfmpegEnoentError(err), true);
  assert.equal(isFfmpegEnoentError(new Error("spawn ffmpeg ENOENT")), true);
  assert.equal(isFfmpegEnoentError(new Error("moov atom not found")), false);
});
