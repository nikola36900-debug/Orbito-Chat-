// =====================================================================
// ORBITO — SUPABASE & APP CONFIGURATION (js/config.js)
// Connected to the Nikola Chat Supabase project so accounts and
// profiles are shared seamlessly across both apps.
//
// SECURITY: NEVER place the service_role or secret key in client code.
// =====================================================================

export const SUPABASE_URL = 'https://feojsmtpebjkqbehylzy.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_ahPw7aHB_dlpqSjzdU1SVA_6RC_xfRM';

// Shared synthetic email domain (<username>@nikola.local)
export const EMAIL_DOMAIN = 'nikola.local';

// App limits & constants
export const FEED_PAGE_SIZE = 20;
export const COMMENTS_PAGE_SIZE = 30;
export const NOTIFICATIONS_PAGE_SIZE = 30;
export const SEARCH_LIMIT = 20;
export const SEARCH_DEBOUNCE_MS = 250;

export const MAX_TEXT_LENGTH = 500;
export const MAX_CAPTION_LENGTH = 500;
export const MAX_STORY_CAPTION_LENGTH = 200;
export const MAX_BLOG_TITLE_LENGTH = 120;
export const MAX_BLOG_BODY_LENGTH = 50000;
export const MAX_COMMENT_LENGTH = 300;
export const MAX_DISPLAY_NAME_LENGTH = 40;
export const MAX_BIO_LENGTH = 160;

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB post-images & photo stories
export const MAX_STORY_VIDEO_BYTES = 25 * 1024 * 1024; // 25 MB video stories
export const MAX_STORY_VIDEO_SECONDS = 30; // 30-second video story limit
export const MAX_COVER_BYTES = 5 * 1024 * 1024;  // 5 MB covers bucket
export const MAX_AVATAR_BYTES = 5 * 1024 * 1024; // 5 MB avatars bucket (matches Nikola Chat)

export const ALLOWED_VIDEO_TYPES = [
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/3gpp',
  'video/x-matroska',
];

export const ALLOWED_VIDEO_EXTENSIONS = [
  'mp4', 'm4v', 'webm', 'mov', '3gp', 'mkv',
];

// Common photo formats accepted by the client before canvas compression to WebP/JPEG
export const ALLOWED_IMAGE_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/pjpeg',
  'image/jfif',
  'image/png',
  'image/x-png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/bmp',
  'image/x-ms-bmp',
  'image/heic',
  'image/heif',
  'image/tiff',
];

export const ALLOWED_IMAGE_EXTENSIONS = [
  'jpg', 'jpeg', 'jpe', 'jfif', 'png', 'webp', 'gif', 'avif', 'bmp', 'heic', 'heif', 'tif', 'tiff',
];

// Storage buckets
export const BUCKET_AVATARS = 'avatars';
export const BUCKET_COVERS = 'covers';
export const BUCKET_POST_IMAGES = 'post-images';
export const BUCKET_STORIES = 'stories';

// Local storage keys
export const BLOG_DRAFT_KEY = 'orbito_blog_draft_v1';
export const THEME_STORAGE_KEY = 'orbito_theme';
export const SEEN_STORIES_KEY = 'orbito_seen_stories_v1';

/**
 * Returns true once valid Supabase URL and anon/publishable key are set.
 */
export function isSupabaseConfigured() {
  const url = String(SUPABASE_URL || '').trim();
  const key = String(SUPABASE_ANON_KEY || '').trim();
  if (!url || !key) return false;
  if (url.includes('YOUR_PROJECT_REF') || key.includes('YOUR_SUPABASE_ANON_KEY')) {
    return false;
  }
  return /^https?:\/\/.+/.test(url);
}
