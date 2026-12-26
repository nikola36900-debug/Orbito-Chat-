// =====================================================================
// ORBITO — IMAGE & VIDEO VALIDATION, PREVIEW & STORAGE (js/images.js)
// Fixes Android WebView photo preview/decode issues using:
//  1. Magic-byte MIME detection (even when Android reports blank/wrong MIME)
//  2. Re-wrapped typed Blob + FileReader data URL for reliable previews
//  3. Canvas compression to WebP/JPEG (EXIF stripped) with safe raw fallback
//  4. Video duration validation (<= 30s) for Stories
// =====================================================================

import { supabase } from './supabase.js';
import {
  ALLOWED_IMAGE_TYPES,
  ALLOWED_IMAGE_EXTENSIONS,
  ALLOWED_VIDEO_TYPES,
  ALLOWED_VIDEO_EXTENSIONS,
  MAX_IMAGE_BYTES,
  MAX_STORY_VIDEO_BYTES,
  MAX_STORY_VIDEO_SECONDS,
  BUCKET_POST_IMAGES,
  BUCKET_STORIES,
} from './config.js';

export function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getFileExtension(name) {
  const clean = String(name || '').toLowerCase();
  const dot = clean.lastIndexOf('.');
  return dot >= 0 ? clean.slice(dot + 1) : '';
}

function extToImageMime(ext) {
  const map = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    jpe: 'image/jpeg',
    jfif: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    gif: 'image/gif',
    avif: 'image/avif',
    bmp: 'image/bmp',
    heic: 'image/heic',
    heif: 'image/heif',
    tif: 'image/tiff',
    tiff: 'image/tiff',
  };
  return map[ext] || '';
}

function extToVideoMime(ext) {
  const map = {
    mp4: 'video/mp4',
    m4v: 'video/mp4',
    webm: 'video/webm',
    mov: 'video/quicktime',
    '3gp': 'video/3gpp',
    mkv: 'video/x-matroska',
  };
  return map[ext] || 'video/mp4';
}

function mimeToExt(mime) {
  const m = String(mime || '').toLowerCase();
  if (m.includes('png')) return 'png';
  if (m.includes('webp')) return 'webp';
  if (m.includes('gif')) return 'gif';
  if (m.includes('avif')) return 'avif';
  if (m.includes('bmp')) return 'bmp';
  if (m.includes('heic')) return 'heic';
  if (m.includes('heif')) return 'heif';
  if (m.includes('webm')) return 'webm';
  if (m.includes('quicktime') || m.includes('mov')) return 'mov';
  if (m.includes('3gpp')) return '3gp';
  if (m.includes('matroska') || m.includes('mkv')) return 'mkv';
  if (m.includes('video/')) return 'mp4';
  return 'jpg';
}

/**
 * Inspect first 12 bytes of a File to detect the true image/video MIME type.
 * Crucial on Android WebView where file.type is often empty or application/octet-stream.
 */
export async function detectMediaMime(file) {
  try {
    const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    if (header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
      return 'image/jpeg';
    }
    if (header.length >= 4 && header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4e && header[3] === 0x47) {
      return 'image/png';
    }
    if (header.length >= 4 && header[0] === 0x47 && header[1] === 0x49 && header[2] === 0x46 && header[3] === 0x38) {
      return 'image/gif';
    }
    if (header.length >= 2 && header[0] === 0x42 && header[1] === 0x4d) {
      return 'image/bmp';
    }
    if (
      header.length >= 12 &&
      header[0] === 0x52 && header[1] === 0x49 && header[2] === 0x46 && header[3] === 0x46 &&
      header[8] === 0x57 && header[9] === 0x45 && header[10] === 0x42 && header[11] === 0x50
    ) {
      return 'image/webp';
    }
    // ISO BMFF (ftyp): HEIC / HEIF / AVIF / MP4 / MOV
    if (header.length >= 12 && header[4] === 0x66 && header[5] === 0x74 && header[6] === 0x79 && header[7] === 0x70) {
      const brand = String.fromCharCode(header[8], header[9], header[10], header[11]).toLowerCase();
      if (brand === 'avif' || brand === 'avis') return 'image/avif';
      if (['heic', 'heix', 'hevc', 'hevx'].includes(brand)) return 'image/heic';
      if (['heif', 'mif1', 'msf1'].includes(brand)) return 'image/heif';
      if (brand === 'qt  ') return 'video/quicktime';
      if (brand.startsWith('3gp')) return 'video/3gpp';
      return 'video/mp4';
    }
    // WebM / MKV EBML header
    if (header.length >= 4 && header[0] === 0x1a && header[1] === 0x45 && header[2] === 0xdf && header[3] === 0xa3) {
      const ext = getFileExtension(file.name);
      return ext === 'mkv' ? 'video/x-matroska' : 'video/webm';
    }
  } catch (err) {
    console.warn('[orbito:images] magic-byte read failed:', err);
  }

  const rawType = String(file.type || '').toLowerCase().trim();
  const ext = getFileExtension(file.name);
  if (rawType && rawType !== 'application/octet-stream') return rawType;
  return extToImageMime(ext) || (ALLOWED_VIDEO_EXTENSIONS.includes(ext) ? extToVideoMime(ext) : '');
}

/**
 * Re-wrap a picked File into a Blob with a guaranteed accurate MIME type.
 */
export async function normalizeTypedBlob(file) {
  const mime = await detectMediaMime(file);
  if (!mime || mime === file.type) return { blob: file, mime: mime || file.type };
  const buf = await file.arrayBuffer();
  return { blob: new Blob([buf], { type: mime }), mime };
}

/**
 * Read a Blob as a Data URL (avoids Android WebView blob: URI rendering bugs).
 */
export function readBlobAsDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Build a reliable image preview URL (data URL with corrected MIME type).
 */
export async function createReliableImagePreview(file) {
  const { blob, mime } = await normalizeTypedBlob(file);
  const dataUrl = await readBlobAsDataUrl(blob);
  return { previewUrl: dataUrl, blob, mime };
}

/**
 * Validate selected image File object before uploading.
 */
export function validateImageFile(file, maxBytes = MAX_IMAGE_BYTES) {
  if (!file) return 'Please pick a photo.';

  const type = String(file.type || '').toLowerCase().trim();
  const ext = getFileExtension(file.name);

  if (type.startsWith('video/') || ALLOWED_VIDEO_EXTENSIONS.includes(ext)) {
    return 'Please choose a photo (use Story Video for short videos).';
  }
  if (type === 'image/svg+xml' || ext === 'svg') {
    return 'SVG files are not supported — please choose a photo.';
  }

  const isKnownMime =
    ALLOWED_IMAGE_TYPES.includes(type) ||
    (type.startsWith('image/') && type !== 'image/svg+xml');
  const isKnownExt = ALLOWED_IMAGE_EXTENSIONS.includes(ext);
  const isGenericAndroid = (!type || type === 'application/octet-stream') && file.size > 0;

  if (!isKnownMime && !isKnownExt && !isGenericAndroid) {
    return 'Please choose a common photo file (JPG, PNG, WebP, GIF, AVIF, BMP, or HEIC).';
  }

  if (file.size > maxBytes) {
    const maxMB = Math.round(maxBytes / (1024 * 1024));
    return `Photos can be up to ${maxMB} MB (this file is ${formatBytes(file.size)}).`;
  }

  return null;
}

/**
 * Validate a selected Story video File (type, size <= 25 MB, duration <= 30s).
 */
export async function validateVideoFile(file, maxBytes = MAX_STORY_VIDEO_BYTES, maxSec = MAX_STORY_VIDEO_SECONDS) {
  if (!file) return { error: 'Please pick a video.', durationSec: 0, mime: '' };

  const mime = (await detectMediaMime(file)) || String(file.type || '').toLowerCase();
  const ext = getFileExtension(file.name);
  const isVideo =
    mime.startsWith('video/') ||
    ALLOWED_VIDEO_TYPES.includes(mime) ||
    ALLOWED_VIDEO_EXTENSIONS.includes(ext);

  if (!isVideo) {
    return { error: 'Please choose a video file (MP4, WebM, MOV, or 3GP).', durationSec: 0, mime };
  }

  if (file.size > maxBytes) {
    const maxMB = Math.round(maxBytes / (1024 * 1024));
    return {
      error: `Story videos can be up to ${maxMB} MB (this file is ${formatBytes(file.size)}).`,
      durationSec: 0,
      mime,
    };
  }

  // Read duration cleanly via hidden <video>
  const durationSec = await new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    const cleanup = () => {
      URL.revokeObjectURL(url);
      v.removeAttribute('src');
    };
    v.onloadedmetadata = () => {
      const dur = Number.isFinite(v.duration) ? v.duration : 0;
      cleanup();
      resolve(dur);
    };
    v.onerror = () => {
      cleanup();
      resolve(0);
    };
    v.src = url;
  });

  if (durationSec > maxSec + 0.5) {
    return {
      error: `Story videos can be up to ${maxSec} seconds (this video is ${Math.round(durationSec)}s).`,
      durationSec,
      mime,
    };
  }

  return {
    error: null,
    durationSec: durationSec > 0 ? Math.min(maxSec, Math.max(1, Math.round(durationSec))) : 15,
    mime: mime.startsWith('video/') ? mime : extToVideoMime(ext),
  };
}

function loadImageFromSrc(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image via canvas.'));
    img.src = src;
  });
}

function canvasToBlob(canvas, mimeType, quality) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

/**
 * Resize/crop an image in the browser to save storage and strip EXIF metadata.
 * Falls back cleanly to the typed raw image if a specific Android device cannot
 * decode an exotic format (e.g. HEIC) on <canvas>.
 */
export async function processImageForUpload(file, mode = 'post') {
  const { blob: typedBlob, mime: detectedMime } = await normalizeTypedBlob(file);
  const safeMime = detectedMime && detectedMime.startsWith('image/') && detectedMime !== 'image/svg+xml'
    ? detectedMime
    : 'image/jpeg';

  try {
    const dataUrl = await readBlobAsDataUrl(typedBlob);
    const img = await loadImageFromSrc(dataUrl);
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    if (mode === 'avatar') {
      const size = 512;
      canvas.width = size;
      canvas.height = size;
      const minSide = Math.min(srcW, srcH);
      const sx = (srcW - minSide) / 2;
      const sy = (srcH - minSide) / 2;
      ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
    } else if (mode === 'cover') {
      const targetW = 1600;
      const targetH = 600;
      const targetRatio = targetW / targetH;
      const srcRatio = srcW / srcH;

      let sx = 0;
      let sy = 0;
      let sw = srcW;
      let sh = srcH;

      if (srcRatio > targetRatio) {
        sw = srcH * targetRatio;
        sx = (srcW - sw) / 2;
      } else {
        sh = srcW / targetRatio;
        sy = (srcH - sh) / 2;
      }

      canvas.width = Math.min(targetW, Math.round(sw));
      canvas.height = Math.min(targetH, Math.round(sh));
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    } else {
      const maxDim = mode === 'story' ? 1440 : 1600;
      const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
      canvas.width = Math.max(1, Math.round(srcW * scale));
      canvas.height = Math.max(1, Math.round(srcH * scale));
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    }

    let blob = await canvasToBlob(canvas, 'image/webp', 0.82);
    let ext = 'webp';
    let contentType = 'image/webp';

    if (!blob || blob.type !== 'image/webp') {
      blob = await canvasToBlob(canvas, 'image/jpeg', 0.84);
      ext = 'jpg';
      contentType = 'image/jpeg';
    }

    if (blob) {
      return { blob, ext, contentType };
    }
  } catch (err) {
    console.warn('[orbito:images] canvas decode failed, uploading raw typed photo:', err);
  }

  // Fallback: upload original image directly (already validated <= maxBytes)
  return {
    blob: typedBlob,
    ext: mimeToExt(safeMime),
    contentType: safeMime === 'image/jpg' ? 'image/jpeg' : safeMime,
  };
}

/**
 * Upload an image File to the given bucket under `${userId}/${uuid}.${ext}`.
 */
export async function uploadImage({ file, userId, bucket, mode = 'post' }) {
  try {
    const processed = await processImageForUpload(file, mode);
    const id = typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const path = `${userId}/${id}.${processed.ext}`;

    const { error } = await supabase.storage
      .from(bucket)
      .upload(path, processed.blob, {
        contentType: processed.contentType,
        upsert: false,
        cacheControl: '31536000',
      });

    if (error) {
      console.error('[orbito:images] upload error:', error);
      return { path: null, publicUrl: null, error: 'Photo upload failed. Please try again.' };
    }

    const publicUrl = getPublicImageUrl(bucket, path);
    return { path, publicUrl, error: null };
  } catch (err) {
    console.error('[orbito:images] process/upload exception:', err);
    return { path: null, publicUrl: null, error: err.message || 'Could not upload photo.' };
  }
}

/**
 * Upload a Story video (<= 25 MB, <= 30s) directly to the stories bucket.
 */
export async function uploadStoryVideo({ file, mime, userId }) {
  try {
    const ext = mimeToExt(mime);
    const id = typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const path = `${userId}/${id}.${ext}`;
    const buf = await file.arrayBuffer();
    const typedBlob = new Blob([buf], { type: mime || 'video/mp4' });

    const { error } = await supabase.storage
      .from(BUCKET_STORIES)
      .upload(path, typedBlob, {
        contentType: mime || 'video/mp4',
        upsert: false,
        cacheControl: '86400',
      });

    if (error) {
      console.error('[orbito:images] video upload error:', error);
      return { path: null, error: 'Video upload failed. Please try a shorter MP4/WebM clip.' };
    }

    return { path, error: null };
  } catch (err) {
    console.error('[orbito:images] video upload exception:', err);
    return { path: null, error: err.message || 'Could not upload video.' };
  }
}

export function getPublicImageUrl(bucket, path) {
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return data?.publicUrl || '';
}

export function getPostImageUrl(path) {
  return getPublicImageUrl(BUCKET_POST_IMAGES, path);
}

export function getStoryImageUrl(path) {
  return getPublicImageUrl(BUCKET_STORIES, path);
}

export function getStoryVideoUrl(path) {
  return getPublicImageUrl(BUCKET_STORIES, path);
}

export function extractPathFromPublicUrl(url, bucket) {
  if (!url) return null;
  const marker = `/storage/v1/object/public/${bucket}/`;
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  return decodeURIComponent(url.slice(idx + marker.length).split('?')[0]);
}

export async function deleteStorageFiles(bucket, paths) {
  const valid = (Array.isArray(paths) ? paths : [paths]).filter(Boolean);
  if (!valid.length) return { error: null };
  try {
    const { error } = await supabase.storage.from(bucket).remove(valid);
    if (error) {
      console.error(`[orbito:images] delete from ${bucket}:`, error);
      return { error };
    }
    return { error: null };
  } catch (err) {
    console.error(`[orbito:images] delete exception:`, err);
    return { error: err };
  }
}
