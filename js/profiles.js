// =====================================================================
// ORBITO — PROFILES & FOLLOWS MODULE (js/profiles.js)
// =====================================================================

import { supabase } from './supabase.js';
import {
  BUCKET_AVATARS,
  BUCKET_COVERS,
  MAX_DISPLAY_NAME_LENGTH,
  MAX_BIO_LENGTH,
  SEARCH_LIMIT,
} from './config.js';
import { uploadImage, extractPathFromPublicUrl, deleteStorageFiles } from './images.js';

function escapeLikePattern(raw) {
  return String(raw || '').replace(/[\\%_]/g, '\\$&');
}

function quotePostgrestFilterValue(value) {
  return `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

export async function fetchProfileById(id) {
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, username, display_name, bio, avatar_url, cover_url, posts_count, followers_count, following_count, created_at')
      .eq('id', id)
      .maybeSingle();

    if (error) {
      console.error('[orbito:profiles] fetchProfileById:', error);
      return { profile: null, error: 'Could not load profile.' };
    }
    return { profile: data, error: null };
  } catch (err) {
    console.error('[orbito:profiles] fetchProfileById exception:', err);
    return { profile: null, error: 'Network problem while loading profile.' };
  }
}

export async function fetchProfileByUsername(username) {
  try {
    const clean = String(username || '').trim().toLowerCase();
    const { data, error } = await supabase
      .from('profiles')
      .select('id, username, display_name, bio, avatar_url, cover_url, posts_count, followers_count, following_count, created_at')
      .eq('username', clean)
      .maybeSingle();

    if (error) {
      console.error('[orbito:profiles] fetchProfileByUsername:', error);
      return { profile: null, error: 'Could not load profile.' };
    }
    return { profile: data, error: null };
  } catch (err) {
    console.error('[orbito:profiles] fetchProfileByUsername exception:', err);
    return { profile: null, error: 'Network problem while loading profile.' };
  }
}

export async function fetchSuggestedUsers(limit = 12) {
  try {
    const { data, error } = await supabase.rpc('suggest_users', { p_limit: limit });
    if (error) {
      console.error('[orbito:profiles] suggest_users:', error);
      return { users: [], error: 'Could not load suggestions.' };
    }
    return { users: data || [], error: null };
  } catch (err) {
    console.error('[orbito:profiles] suggest_users exception:', err);
    return { users: [], error: 'Network problem loading suggestions.' };
  }
}

export async function checkIsFollowing(myId, targetId) {
  if (!myId || !targetId || myId === targetId) return false;
  try {
    const { data, error } = await supabase
      .from('follows')
      .select('following_id')
      .eq('follower_id', myId)
      .eq('following_id', targetId)
      .maybeSingle();
    if (error) {
      console.error('[orbito:profiles] checkIsFollowing:', error);
      return false;
    }
    return Boolean(data);
  } catch (err) {
    console.error('[orbito:profiles] checkIsFollowing exception:', err);
    return false;
  }
}

export async function followUser(myId, targetId) {
  try {
    const { error } = await supabase
      .from('follows')
      .insert({ follower_id: myId, following_id: targetId });
    if (error) {
      console.error('[orbito:profiles] followUser:', error);
      return { error: 'Could not follow user.' };
    }
    return { error: null };
  } catch (err) {
    console.error('[orbito:profiles] followUser exception:', err);
    return { error: 'Network problem while following.' };
  }
}

export async function unfollowUser(myId, targetId) {
  try {
    const { error } = await supabase
      .from('follows')
      .delete()
      .eq('follower_id', myId)
      .eq('following_id', targetId);
    if (error) {
      console.error('[orbito:profiles] unfollowUser:', error);
      return { error: 'Could not unfollow user.' };
    }
    return { error: null };
  } catch (err) {
    console.error('[orbito:profiles] unfollowUser exception:', err);
    return { error: 'Network problem while unfollowing.' };
  }
}

export async function fetchFollowersList(userId) {
  try {
    const { data, error } = await supabase
      .from('follows')
      .select('follower:profiles!follows_follower_id_fkey(id, username, display_name, avatar_url)')
      .eq('following_id', userId)
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      console.error('[orbito:profiles] fetchFollowersList:', error);
      return { users: [], error: 'Could not load followers.' };
    }
    return { users: (data || []).map((r) => r.follower).filter(Boolean), error: null };
  } catch (err) {
    console.error('[orbito:profiles] fetchFollowersList exception:', err);
    return { users: [], error: 'Network problem loading followers.' };
  }
}

export async function fetchFollowingList(userId) {
  try {
    const { data, error } = await supabase
      .from('follows')
      .select('following:profiles!follows_following_id_fkey(id, username, display_name, avatar_url)')
      .eq('follower_id', userId)
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      console.error('[orbito:profiles] fetchFollowingList:', error);
      return { users: [], error: 'Could not load following list.' };
    }
    return { users: (data || []).map((r) => r.following).filter(Boolean), error: null };
  } catch (err) {
    console.error('[orbito:profiles] fetchFollowingList exception:', err);
    return { users: [], error: 'Network problem loading following list.' };
  }
}

export async function searchPeople(query, myId) {
  const clean = String(query || '').trim();
  if (!clean) return { users: [], error: null };

  const pattern = quotePostgrestFilterValue(`%${escapeLikePattern(clean)}%`);
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, username, display_name, bio, avatar_url, followers_count')
      .neq('id', myId)
      .or(`username.ilike.${pattern},display_name.ilike.${pattern}`)
      .order('followers_count', { ascending: false })
      .limit(SEARCH_LIMIT);

    if (error) {
      console.error('[orbito:profiles] searchPeople:', error);
      return { users: [], error: 'Search failed. Try again.' };
    }

    const users = data || [];
    if (!users.length) return { users: [], error: null };

    // Fetch follow status in one query
    const ids = users.map((u) => u.id);
    const { data: followRows } = await supabase
      .from('follows')
      .select('following_id')
      .eq('follower_id', myId)
      .in('following_id', ids);

    const followingSet = new Set((followRows || []).map((r) => r.following_id));
    return {
      users: users.map((u) => ({ ...u, is_following: followingSet.has(u.id) })),
      error: null,
    };
  } catch (err) {
    console.error('[orbito:profiles] searchPeople exception:', err);
    return { users: [], error: 'Network problem while searching.' };
  }
}

export async function updateOwnProfile({
  userId,
  currentProfile,
  displayName,
  bio,
  avatarFile,
  coverFile,
  removeAvatar = false,
  removeCover = false,
}) {
  const cleanName = String(displayName || '').trim();
  const cleanBio = String(bio || '').trim();

  if (cleanName.length < 1 || cleanName.length > MAX_DISPLAY_NAME_LENGTH) {
    return { profile: null, error: `Display name must be 1–${MAX_DISPLAY_NAME_LENGTH} characters.` };
  }
  if (cleanBio.length > MAX_BIO_LENGTH) {
    return { profile: null, error: `Bio can be up to ${MAX_BIO_LENGTH} characters.` };
  }

  let newAvatarUrl = removeAvatar ? null : currentProfile?.avatar_url || null;
  let newCoverUrl = removeCover ? null : currentProfile?.cover_url || null;
  let uploadedAvatarPath = null;
  let uploadedCoverPath = null;

  if (avatarFile) {
    const res = await uploadImage({
      file: avatarFile,
      userId,
      bucket: BUCKET_AVATARS,
      mode: 'avatar',
    });
    if (res.error) return { profile: null, error: res.error };
    uploadedAvatarPath = res.path;
    newAvatarUrl = res.publicUrl;
  }

  if (coverFile) {
    const res = await uploadImage({
      file: coverFile,
      userId,
      bucket: BUCKET_COVERS,
      mode: 'cover',
    });
    if (res.error) {
      if (uploadedAvatarPath) await deleteStorageFiles(BUCKET_AVATARS, uploadedAvatarPath);
      return { profile: null, error: res.error };
    }
    uploadedCoverPath = res.path;
    newCoverUrl = res.publicUrl;
  }

  try {
    const { data, error } = await supabase
      .from('profiles')
      .update({
        display_name: cleanName,
        bio: cleanBio || null,
        avatar_url: newAvatarUrl,
        cover_url: newCoverUrl,
      })
      .eq('id', userId)
      .select('id, username, display_name, bio, avatar_url, cover_url, posts_count, followers_count, following_count, created_at')
      .single();

    if (error) {
      console.error('[orbito:profiles] updateOwnProfile:', error);
      // Roll back newly uploaded files
      if (uploadedAvatarPath) await deleteStorageFiles(BUCKET_AVATARS, uploadedAvatarPath);
      if (uploadedCoverPath) await deleteStorageFiles(BUCKET_COVERS, uploadedCoverPath);
      return { profile: null, error: 'Could not save profile changes.' };
    }

    // Best-effort delete replaced old files
    if ((avatarFile || removeAvatar) && currentProfile?.avatar_url) {
      const oldPath = extractPathFromPublicUrl(currentProfile.avatar_url, BUCKET_AVATARS);
      if (oldPath && oldPath !== uploadedAvatarPath) {
        await deleteStorageFiles(BUCKET_AVATARS, oldPath);
      }
    }
    if ((coverFile || removeCover) && currentProfile?.cover_url) {
      const oldPath = extractPathFromPublicUrl(currentProfile.cover_url, BUCKET_COVERS);
      if (oldPath && oldPath !== uploadedCoverPath) {
        await deleteStorageFiles(BUCKET_COVERS, oldPath);
      }
    }

    return { profile: data, error: null };
  } catch (err) {
    console.error('[orbito:profiles] updateOwnProfile exception:', err);
    if (uploadedAvatarPath) await deleteStorageFiles(BUCKET_AVATARS, uploadedAvatarPath);
    if (uploadedCoverPath) await deleteStorageFiles(BUCKET_COVERS, uploadedCoverPath);
    return { profile: null, error: 'Network problem while saving profile.' };
  }
}
