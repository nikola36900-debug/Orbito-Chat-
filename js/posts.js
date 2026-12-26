// =====================================================================
// ORBITO — POSTS, LIKES, BOOKMARKS & COMMENTS (js/posts.js)
// FUTURE: edit post, video posts, reposts, hashtag search.
// =====================================================================

import { supabase } from './supabase.js';
import {
  FEED_PAGE_SIZE,
  COMMENTS_PAGE_SIZE,
  SEARCH_LIMIT,
  MAX_TEXT_LENGTH,
  MAX_CAPTION_LENGTH,
  MAX_BLOG_TITLE_LENGTH,
  MAX_BLOG_BODY_LENGTH,
  MAX_COMMENT_LENGTH,
  BUCKET_POST_IMAGES,
} from './config.js';
import { uploadImage, deleteStorageFiles } from './images.js';

function escapeLikePattern(raw) {
  return String(raw || '').replace(/[\\%_]/g, '\\$&');
}

function quotePostgrestFilterValue(value) {
  return `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/**
 * Load a feed page via the get_feed RPC.
 */
export async function fetchFeed({
  feed = 'discover',
  before = null,
  limit = FEED_PAGE_SIZE,
  author = null,
  kind = null,
  saved = false,
} = {}) {
  try {
    const { data, error } = await supabase.rpc('get_feed', {
      p_feed: feed,
      p_before: before,
      p_limit: limit,
      p_author: author,
      p_kind: kind,
      p_saved: saved,
    });

    if (error) {
      console.error('[orbito:posts] get_feed:', error);
      return { posts: [], error: 'Could not load posts. Try again.' };
    }
    return { posts: data || [], error: null };
  } catch (err) {
    console.error('[orbito:posts] get_feed exception:', err);
    return { posts: [], error: 'Network problem while loading feed.' };
  }
}

/**
 * Fetch a single full post (including full blog body) with author info and my like/bookmark flags.
 */
export async function fetchPostById(postId, myId) {
  try {
    const { data: post, error } = await supabase
      .from('posts')
      .select(`
        id, author_id, kind, title, body, image_path, cover_path,
        likes_count, comments_count, created_at,
        author:profiles!posts_author_id_fkey(id, username, display_name, avatar_url)
      `)
      .eq('id', postId)
      .maybeSingle();

    if (error) {
      console.error('[orbito:posts] fetchPostById:', error);
      return { post: null, error: 'Could not load post.' };
    }
    if (!post) {
      return { post: null, error: null };
    }

    const [{ data: likeRow }, { data: saveRow }] = await Promise.all([
      supabase
        .from('likes')
        .select('post_id')
        .eq('post_id', postId)
        .eq('user_id', myId)
        .maybeSingle(),
      supabase
        .from('bookmarks')
        .select('post_id')
        .eq('post_id', postId)
        .eq('user_id', myId)
        .maybeSingle(),
    ]);

    return {
      post: {
        id: post.id,
        author_id: post.author_id,
        username: post.author?.username || 'user',
        display_name: post.author?.display_name || post.author?.username || 'User',
        avatar_url: post.author?.avatar_url || null,
        kind: post.kind,
        title: post.title,
        body: post.body,
        image_path: post.image_path,
        cover_path: post.cover_path,
        likes_count: post.likes_count,
        comments_count: post.comments_count,
        created_at: post.created_at,
        liked_by_me: Boolean(likeRow),
        saved_by_me: Boolean(saveRow),
      },
      error: null,
    };
  } catch (err) {
    console.error('[orbito:posts] fetchPostById exception:', err);
    return { post: null, error: 'Network problem while loading post.' };
  }
}

export async function createTextPost(authorId, body) {
  const clean = String(body || '').trim();
  if (clean.length < 1 || clean.length > MAX_TEXT_LENGTH) {
    return { post: null, error: `Text posts must be 1–${MAX_TEXT_LENGTH} characters.` };
  }

  try {
    const { data, error } = await supabase
      .from('posts')
      .insert({ author_id: authorId, kind: 'text', body: clean })
      .select('id')
      .single();

    if (error) {
      console.error('[orbito:posts] createTextPost:', error);
      return { post: null, error: 'Could not publish post.' };
    }
    return { post: data, error: null };
  } catch (err) {
    console.error('[orbito:posts] createTextPost exception:', err);
    return { post: null, error: 'Network problem while publishing.' };
  }
}

export async function createPhotoPost(authorId, file, caption, onProgress) {
  const cleanCaption = String(caption || '').trim();
  if (cleanCaption.length > MAX_CAPTION_LENGTH) {
    return { post: null, error: `Caption can be up to ${MAX_CAPTION_LENGTH} characters.` };
  }

  if (onProgress) onProgress(25);
  const uploaded = await uploadImage({
    file,
    userId: authorId,
    bucket: BUCKET_POST_IMAGES,
    mode: 'post',
  });
  if (uploaded.error) return { post: null, error: uploaded.error };

  if (onProgress) onProgress(75);
  try {
    const { data, error } = await supabase
      .from('posts')
      .insert({
        author_id: authorId,
        kind: 'photo',
        image_path: uploaded.path,
        body: cleanCaption || null,
      })
      .select('id')
      .single();

    if (error) {
      console.error('[orbito:posts] createPhotoPost:', error);
      // Clean up orphan file if DB insert fails
      await deleteStorageFiles(BUCKET_POST_IMAGES, uploaded.path);
      return { post: null, error: 'Could not save photo post.' };
    }

    if (onProgress) onProgress(100);
    return { post: data, error: null };
  } catch (err) {
    console.error('[orbito:posts] createPhotoPost exception:', err);
    await deleteStorageFiles(BUCKET_POST_IMAGES, uploaded.path);
    return { post: null, error: 'Network problem while publishing photo.' };
  }
}

export async function createBlogPost(authorId, { title, body, coverFile }, onProgress) {
  const cleanTitle = String(title || '').trim();
  const cleanBody = String(body || '').trim();

  if (cleanTitle.length < 1 || cleanTitle.length > MAX_BLOG_TITLE_LENGTH) {
    return { post: null, error: `Title must be 1–${MAX_BLOG_TITLE_LENGTH} characters.` };
  }
  if (cleanBody.length < 1 || cleanBody.length > MAX_BLOG_BODY_LENGTH) {
    return { post: null, error: `Body must be 1–${MAX_BLOG_BODY_LENGTH.toLocaleString()} characters.` };
  }

  let coverPath = null;
  if (coverFile) {
    if (onProgress) onProgress(30);
    const uploaded = await uploadImage({
      file: coverFile,
      userId: authorId,
      bucket: BUCKET_POST_IMAGES,
      mode: 'post',
    });
    if (uploaded.error) return { post: null, error: uploaded.error };
    coverPath = uploaded.path;
  }

  if (onProgress) onProgress(78);
  try {
    const { data, error } = await supabase
      .from('posts')
      .insert({
        author_id: authorId,
        kind: 'blog',
        title: cleanTitle,
        body: cleanBody,
        cover_path: coverPath,
      })
      .select('id')
      .single();

    if (error) {
      console.error('[orbito:posts] createBlogPost:', error);
      if (coverPath) await deleteStorageFiles(BUCKET_POST_IMAGES, coverPath);
      return { post: null, error: 'Could not publish blog post.' };
    }

    if (onProgress) onProgress(100);
    return { post: data, error: null };
  } catch (err) {
    console.error('[orbito:posts] createBlogPost exception:', err);
    if (coverPath) await deleteStorageFiles(BUCKET_POST_IMAGES, coverPath);
    return { post: null, error: 'Network problem while publishing blog.' };
  }
}

export async function deletePost(post) {
  try {
    const { error } = await supabase
      .from('posts')
      .delete()
      .eq('id', post.id);

    if (error) {
      console.error('[orbito:posts] deletePost:', error);
      return { error: 'Could not delete post.' };
    }

    // Delete associated storage files best-effort
    const filesToDelete = [post.image_path, post.cover_path].filter(Boolean);
    if (filesToDelete.length) {
      await deleteStorageFiles(BUCKET_POST_IMAGES, filesToDelete);
    }

    return { error: null };
  } catch (err) {
    console.error('[orbito:posts] deletePost exception:', err);
    return { error: 'Network problem while deleting post.' };
  }
}

export async function setPostLike(myId, postId, liked) {
  try {
    const res = liked
      ? await supabase.from('likes').insert({ user_id: myId, post_id: postId })
      : await supabase.from('likes').delete().eq('user_id', myId).eq('post_id', postId);

    if (res.error) {
      console.error('[orbito:posts] setPostLike:', res.error);
      return { error: 'Could not update like.' };
    }
    return { error: null };
  } catch (err) {
    console.error('[orbito:posts] setPostLike exception:', err);
    return { error: 'Network problem updating like.' };
  }
}

export async function setPostBookmark(myId, postId, saved) {
  try {
    const res = saved
      ? await supabase.from('bookmarks').insert({ user_id: myId, post_id: postId })
      : await supabase.from('bookmarks').delete().eq('user_id', myId).eq('post_id', postId);

    if (res.error) {
      console.error('[orbito:posts] setPostBookmark:', res.error);
      return { error: 'Could not update saved state.' };
    }
    return { error: null };
  } catch (err) {
    console.error('[orbito:posts] setPostBookmark exception:', err);
    return { error: 'Network problem updating saved state.' };
  }
}

export async function fetchComments(postId, offset = 0) {
  try {
    const { data, error } = await supabase
      .from('comments')
      .select(`
        id, post_id, author_id, body, created_at,
        author:profiles!comments_author_id_fkey(id, username, display_name, avatar_url)
      `)
      .eq('post_id', postId)
      .order('created_at', { ascending: true })
      .range(offset, offset + COMMENTS_PAGE_SIZE - 1);

    if (error) {
      console.error('[orbito:posts] fetchComments:', error);
      return { comments: [], hasMore: false, error: 'Could not load comments.' };
    }

    const list = data || [];
    return { comments: list, hasMore: list.length === COMMENTS_PAGE_SIZE, error: null };
  } catch (err) {
    console.error('[orbito:posts] fetchComments exception:', err);
    return { comments: [], hasMore: false, error: 'Network problem loading comments.' };
  }
}

export async function addComment(postId, authorId, body) {
  const clean = String(body || '').trim();
  if (clean.length < 1 || clean.length > MAX_COMMENT_LENGTH) {
    return { comment: null, error: `Comments must be 1–${MAX_COMMENT_LENGTH} characters.` };
  }

  try {
    const { data, error } = await supabase
      .from('comments')
      .insert({ post_id: postId, author_id: authorId, body: clean })
      .select(`
        id, post_id, author_id, body, created_at,
        author:profiles!comments_author_id_fkey(id, username, display_name, avatar_url)
      `)
      .single();

    if (error) {
      console.error('[orbito:posts] addComment:', error);
      return { comment: null, error: 'Could not post comment.' };
    }
    return { comment: data, error: null };
  } catch (err) {
    console.error('[orbito:posts] addComment exception:', err);
    return { comment: null, error: 'Network problem posting comment.' };
  }
}

export async function deleteComment(commentId) {
  try {
    const { error } = await supabase
      .from('comments')
      .delete()
      .eq('id', commentId);

    if (error) {
      console.error('[orbito:posts] deleteComment:', error);
      return { error: 'Could not delete comment.' };
    }
    return { error: null };
  } catch (err) {
    console.error('[orbito:posts] deleteComment exception:', err);
    return { error: 'Network problem deleting comment.' };
  }
}

export async function searchPosts(query, myId) {
  const clean = String(query || '').trim();
  if (!clean) return { posts: [], error: null };

  const pattern = quotePostgrestFilterValue(`%${escapeLikePattern(clean)}%`);
  try {
    const { data, error } = await supabase
      .from('posts')
      .select(`
        id, author_id, kind, title, body, image_path, cover_path,
        likes_count, comments_count, created_at,
        author:profiles!posts_author_id_fkey(id, username, display_name, avatar_url)
      `)
      .or(`body.ilike.${pattern},title.ilike.${pattern}`)
      .order('created_at', { ascending: false })
      .limit(SEARCH_LIMIT);

    if (error) {
      console.error('[orbito:posts] searchPosts:', error);
      return { posts: [], error: 'Search failed. Try again.' };
    }

    const rows = data || [];
    if (!rows.length) return { posts: [], error: null };

    const ids = rows.map((p) => p.id);
    const [{ data: likesRows }, { data: savedRows }] = await Promise.all([
      supabase.from('likes').select('post_id').eq('user_id', myId).in('post_id', ids),
      supabase.from('bookmarks').select('post_id').eq('user_id', myId).in('post_id', ids),
    ]);

    const likedSet = new Set((likesRows || []).map((r) => r.post_id));
    const savedSet = new Set((savedRows || []).map((r) => r.post_id));

    return {
      posts: rows.map((p) => ({
        id: p.id,
        author_id: p.author_id,
        username: p.author?.username || 'user',
        display_name: p.author?.display_name || p.author?.username || 'User',
        avatar_url: p.author?.avatar_url || null,
        kind: p.kind,
        title: p.title,
        body: p.kind === 'blog' ? String(p.body || '').slice(0, 300) : p.body,
        image_path: p.image_path,
        cover_path: p.cover_path,
        likes_count: p.likes_count,
        comments_count: p.comments_count,
        created_at: p.created_at,
        liked_by_me: likedSet.has(p.id),
        saved_by_me: savedSet.has(p.id),
      })),
      error: null,
    };
  } catch (err) {
    console.error('[orbito:posts] searchPosts exception:', err);
    return { posts: [], error: 'Network problem while searching posts.' };
  }
}

/**
 * Subscribe to new posts on Discover so we can show a subtle "New posts" pill.
 */
export function subscribeNewPosts(onInsert) {
  const channelName = `orbito-discover-posts-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const channel = supabase
    .channel(channelName)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'posts' },
      (payload) => {
        if (onInsert) onInsert(payload.new);
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}
