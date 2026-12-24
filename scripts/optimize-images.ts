import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import sharp from "../apps/api/node_modules/sharp";

export interface ImageManifestEntry {
  source: string;
  width: number;
  height: number;
  sourceBytes: number;
  jxl?: string;
  jxlBytes?: number;
  avif?: string;
  avifBytes?: number;
  webp?: string;
  webpBytes?: number;
}

export type ImageManifest = Record<string, ImageManifestEntry>;

const ROOT = path.resolve(import.meta.dir, "..");
const PUBLIC_DIR = path.join(ROOT, "apps", "web", "public");
const TARGET_DIR = path.join(PUBLIC_DIR, "landing");
const MANIFEST_PATH = path.join(ROOT, "apps", "web", "lib", "generated", "image-manifest.json");
const SOURCE_EXTS = new Set([".jpg", ".jpeg", ".png"]);

function walkSourceImages(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkSourceImages(full));
    } else if (SOURCE_EXTS.has(path.extname(entry.name).toLowerCase())) {
      results.push(full);
    }
  }
  return results.sort();
}

function toWebPath(absPath: string): string {
  return "/" + path.relative(PUBLIC_DIR, absPath).split(path.sep).join("/");
}

function hasFfmpegJxl(): boolean {
  const probe = spawnSync("ffmpeg", ["-hide_banner", "-encoders"], { encoding: "utf8" });
  return probe.status === 0 && /libjxl/.test(probe.stdout || "");
}

function keepIfSmaller(candidatePath: string, sourceBytes: number): number | undefined {
  if (!fs.existsSync(candidatePath)) return undefined;
  const bytes = fs.statSync(candidatePath).size;
  if (bytes > 0 && bytes < sourceBytes) {
    return bytes;
  }
  fs.unlinkSync(candidatePath);
  return undefined;
}

async function optimizeAll() {
  const files = walkSourceImages(TARGET_DIR);
  const canEncodeJxl = hasFfmpegJxl();
  const manifest: ImageManifest = {};

  let totalSource = 0;
  let totalBest = 0;

  if (!canEncodeJxl) {
    console.warn("⚠️ ffmpeg libjxl encoder not detected; keeping any existing .jxl files and generating AVIF + WebP.");
  }

  for (const srcPath of files) {
    const ext = path.extname(srcPath).toLowerCase();
    const baseNoExt = srcPath.slice(0, -ext.length);
    const sourceBytes = fs.statSync(srcPath).size;
    const meta = await sharp(srcPath).metadata();
    const width = meta.width ?? 0;
    const height = meta.height ?? 0;

    const webPath = toWebPath(srcPath);
    const webpPath = `${baseNoExt}.webp`;
    const avifPath = `${baseNoExt}.avif`;
    const jxlPath = `${baseNoExt}.jxl`;

    await sharp(srcPath)
      .rotate()
      .webp({ quality: ext === ".png" ? 86 : 82, effort: 6 })
      .toFile(webpPath);

    await sharp(srcPath)
      .rotate()
      .avif({ quality: ext === ".png" ? 58 : 54, effort: 5 })
      .toFile(avifPath);

    if (canEncodeJxl) {
      const distance = ext === ".png" ? "1.8" : "2.2";
      const res = spawnSync(
        "ffmpeg",
        ["-y", "-v", "error", "-i", srcPath, "-c:v", "libjxl", "-distance", distance, "-effort", "7", "-f", "image2", jxlPath],
        { encoding: "utf8" }
      );
      if (res.status !== 0 && fs.existsSync(jxlPath)) {
        fs.unlinkSync(jxlPath);
      }
    }

    const webpBytes = keepIfSmaller(webpPath, sourceBytes);
    const avifBytes = keepIfSmaller(avifPath, sourceBytes);
    const jxlBytes = keepIfSmaller(jxlPath, sourceBytes);

    const entry: ImageManifestEntry = { source: webPath, width, height, sourceBytes };
    if (jxlBytes !== undefined) {
      entry.jxl = toWebPath(jxlPath);
      entry.jxlBytes = jxlBytes;
    }
    if (avifBytes !== undefined) {
      entry.avif = toWebPath(avifPath);
      entry.avifBytes = avifBytes;
    }
    if (webpBytes !== undefined) {
      entry.webp = toWebPath(webpPath);
      entry.webpBytes = webpBytes;
    }

    manifest[webPath] = entry;
    const minBytes = Math.min(sourceBytes, jxlBytes ?? sourceBytes, avifBytes ?? sourceBytes, webpBytes ?? sourceBytes);
    totalSource += sourceBytes;
    totalBest += minBytes;

    console.log(
      `✓ ${webPath} | src=${(sourceBytes / 1024).toFixed(1)}KB | jxl=${jxlBytes ? (jxlBytes / 1024).toFixed(1) + "KB" : "skip"} | avif=${avifBytes ? (avifBytes / 1024).toFixed(1) + "KB" : "skip"} | webp=${webpBytes ? (webpBytes / 1024).toFixed(1) + "KB" : "skip"}`
    );
  }

  fs.mkdirSync(path.dirname(MANIFEST_PATH), { recursive: true });
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + "\n", "utf8");

  const pct = totalSource > 0 ? (((totalSource - totalBest) / totalSource) * 100).toFixed(1) : "0.0";
  console.log(`\n📦 Manifest written: ${path.relative(ROOT, MANIFEST_PATH)}`);
  console.log(`📉 Best-tier payload total: ${(totalBest / 1024).toFixed(1)} KB vs ${(totalSource / 1024).toFixed(1)} KB original (-${pct}%)`);
}

function auditManifest() {
  if (!fs.existsSync(MANIFEST_PATH)) {
    console.error(`❌ Missing manifest: ${MANIFEST_PATH}. Run 'bun run images:optimize' first.`);
    process.exit(1);
  }
  const manifest: ImageManifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const sources = walkSourceImages(TARGET_DIR);
  let failures = 0;

  for (const srcPath of sources) {
    const webPath = toWebPath(srcPath);
    const entry = manifest[webPath];
    if (!entry) {
      console.error(`❌ Missing manifest entry for ${webPath}`);
      failures++;
      continue;
    }
    for (const key of ["jxl", "avif", "webp"] as const) {
      const variant = entry[key];
      if (variant) {
        const diskPath = path.join(PUBLIC_DIR, variant.replace(/^\//, ""));
        if (!fs.existsSync(diskPath)) {
          console.error(`❌ Missing generated file on disk: ${variant}`);
          failures++;
        }
      }
    }
    if (!entry.avif && !entry.webp && !entry.jxl) {
      console.error(`❌ No compressed variant registered for ${webPath}`);
      failures++;
    }
  }

  if (failures > 0) {
    process.exit(1);
  }
  console.log(`✅ Image audit passed: ${Object.keys(manifest).length} assets verified on disk.`);
}

if (process.argv.includes("--audit")) {
  auditManifest();
} else {
  await optimizeAll();
}
