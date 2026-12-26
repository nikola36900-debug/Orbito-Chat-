// =====================================================================
// ORBITO — 24-HOUR STORIES MODULE (js/stories.js)
// Supports Photo Stories and Text Stories with gradient backgrounds.
// Stories auto-expire after 24 hours (expires_at > now()).
// =====================================================================

import { supabase } from './supabase.js';
import {
  BUCKET_STORIES,
  MAX_STORY_CAPTION_LENGTH,
  SEEN_STORIES_KEY,
} from './config.js';
import { uploadImage, uploadStoryVideo, deleteStorageFiles } from './images.js';

export const STORY_BACKGROUNDS = [
  { id: 'sunset', css: 'linear-gradient(145deg, #F0471F 0%, #F78E59 100%)' },
  { id: 'insta', css: 'linear-gradient(145deg, #833AB4 0%, #E1306C 52%, #FCAF45 100%)' },
  { id: 'mono', css: 'linear-gradient(145deg, #111111 0%, #434343 100%)' },
  { id: 'ocean', css: 'linear-gradient(145deg, #0284C7 0%, #14B8A6 100%)' },
  { id: 'sage', css: 'linear-gradient(145deg, #1F5139 0%, #5F9E78 100%)' },
  { id: 'berry', css: 'linear-gradient(145deg, #4C1D95 0%, #DB2777 100%)' },
];

export function getStoryBgCss(bgId) {
  return (STORY_BACKGROUNDS.find((b) => b.id === bgId) || STORY_BACKGROUNDS[0]).css;
}

function getLocalSeenSet() {
  try {
    const raw = localStorage.getItem(SEEN_STORIES_KEY);
    if (!raw) return new Set();
    return new Set(JSON.parse(raw));
  } catch {
    return new Set();
  }
}

function saveLocalSeen(storyId) {
  try {
    const set = getLocalSeenSet();
    set.add(storyId);
    const trimmed = Array.from(set).slice(-300);
    localStorage.setItem(SEEN_STORIES_KEY, JSON.stringify(trimmed));
  } catch { /* ignore */ }
}

/**
 * Fetch all active (non-expired) stories grouped by user.
 * Returns { groups: [{ author_id, username, display_name, avatar_url, hasUnseen, stories: [] }], myStories: [] }
 */
export async function fetchActiveStoryGroups(myId) {
  try {
    const { data, error } = await supabase.rpc('get_active_stories');
    if (error) {
      console.error('[orbito:stories] get_active_stories:', error);
      return { myStories: [], groups: [], error: null };
    }

    const localSeen = getLocalSeenSet();
    const byUser = new Map();

    (data || []).forEach((s) => {
      const seen = Boolean(s.seen_by_me) || localSeen.has(s.id) || s.author_id === myId;
      const item = { ...s, seen };
      if (!byUser.has(s.author_id)) {
        byUser.set(s.author_id, {
          author_id: s.author_id,
          username: s.username,
          display_name: s.display_name,
          avatar_url: s.avatar_url,
          stories: [],
          hasUnseen: false,
        });
      }
      const g = byUser.get(s.author_id);
      g.stories.push(item);
      if (!seen) g.hasUnseen = true;
    });

    const myGroup = byUser.get(myId) || null;
    byUser.delete(myId);

    const others = Array.from(byUser.values()).sort((a, b) => {
      if (a.hasUnseen !== b.hasUnseen) return a.hasUnseen ? -1 : 1;
      const latestA = a.stories[a.stories.length - 1]?.created_at || '';
      const latestB = b.stories[b.stories.length - 1]?.created_at || '';
      return latestB.localeCompare(latestA);
    });

    return { myGroup, groups: others, error: null };
  } catch (err) {
    console.error('[orbito:stories] fetchActiveStoryGroups exception:', err);
    return { myGroup: null, groups: [], error: null };
  }
}

export async function createPhotoStory(authorId, file, caption, onProgress) {
  const cleanCaption = String(caption || '').trim();
  if (cleanCaption.length > MAX_STORY_CAPTION_LENGTH) {
    return { story: null, error: `Caption can be up to ${MAX_STORY_CAPTION_LENGTH} characters.` };
  }

  if (onProgress) onProgress(30);
  const uploaded = await uploadImage({
    file,
    userId: authorId,
    bucket: BUCKET_STORIES,
    mode: 'story',
  });
  if (uploaded.error) return { story: null, error: uploaded.error };

  if (onProgress) onProgress(80);
  try {
    const { data, error } = await supabase
      .from('stories')
      .insert({
        author_id: authorId,
        kind: 'photo',
        image_path: uploaded.path,
        caption: cleanCaption || null,
      })
      .select('id')
      .single();

    if (error) {
      console.error('[orbito:stories] createPhotoStory:', error);
      await deleteStorageFiles(BUCKET_STORIES, uploaded.path);
      return { story: null, error: 'Could not publish story. Make sure schema.sql is up to date.' };
    }
    if (onProgress) onProgress(100);
    return { story: data, error: null };
  } catch (err) {
    console.error('[orbito:stories] createPhotoStory exception:', err);
    await deleteStorageFiles(BUCKET_STORIES, uploaded.path);
    return { story: null, error: 'Network problem publishing story.' };
  }
}

export async function createTextStory(authorId, textBody, bgStyle = 'sunset') {
  const clean = String(textBody || '').trim();
  if (clean.length < 1 || clean.length > MAX_STORY_CAPTION_LENGTH) {
    return { story: null, error: `Text stories must be 1–${MAX_STORY_CAPTION_LENGTH} characters.` };
  }

  try {
    const { data, error } = await supabase
      .from('stories')
      .insert({
        author_id: authorId,
        kind: 'text',
        text_body: clean,
        bg_style: bgStyle,
      })
      .select('id')
      .single();

    if (error) {
      console.error('[orbito:stories] createTextStory:', error);
      return { story: null, error: 'Could not publish story. Make sure schema.sql is up to date.' };
    }
    return { story: data, error: null };
  } catch (err) {
    console.error('[orbito:stories] createTextStory exception:', err);
    return { story: null, error: 'Network problem publishing story.' };
  }
}

export async function createVideoStory(authorId, file, mime, durationSec, caption, onProgress) {
  const cleanCaption = String(caption || '').trim();
  if (cleanCaption.length > MAX_STORY_CAPTION_LENGTH) {
    return { story: null, error: `Caption can be up to ${MAX_STORY_CAPTION_LENGTH} characters.` };
  }

  if (onProgress) onProgress(30);
  const uploaded = await uploadStoryVideo({
    file,
    mime,
    userId: authorId,
  });
  if (uploaded.error) return { story: null, error: uploaded.error };

  if (onProgress) onProgress(80);
  try {
    const { data, error } = await supabase
      .from('stories')
      .insert({
        author_id: authorId,
        kind: 'video',
        video_path: uploaded.path,
        duration_sec: durationSec || 15,
        caption: cleanCaption || null,
      })
      .select('id')
      .single();

    if (error) {
      console.error('[orbito:stories] createVideoStory:', error);
      await deleteStorageFiles(BUCKET_STORIES, uploaded.path);
      return { story: null, error: 'Could not publish video story.' };
    }
    if (onProgress) onProgress(100);
    return { story: data, error: null };
  } catch (err) {
    console.error('[orbito:stories] createVideoStory exception:', err);
    await deleteStorageFiles(BUCKET_STORIES, uploaded.path);
    return { story: null, error: 'Network problem publishing video story.' };
  }
}

export async function deleteStory(story) {
  try {
    const { error } = await supabase
      .from('stories')
      .delete()
      .eq('id', story.id);

    if (error) {
      console.error('[orbito:stories] deleteStory:', error);
      return { error: 'Could not delete story.' };
    }
    const files = [story.image_path, story.video_path].filter(Boolean);
    if (files.length) {
      await deleteStorageFiles(BUCKET_STORIES, files);
    }
    return { error: null };
  } catch (err) {
    console.error('[orbito:stories] deleteStory exception:', err);
    return { error: 'Network problem deleting story.' };
  }
}

export async function markStoryViewed(story, myId) {
  if (!story?.id || !myId) return;
  saveLocalSeen(story.id);
  if (story.author_id === myId) return;
  try {
    await supabase
      .from('story_views')
      .upsert(
        { story_id: story.id, viewer_id: myId },
        { onConflict: 'story_id,viewer_id', ignoreDuplicates: true }
      );
  } catch { /* best effort */ }
}
