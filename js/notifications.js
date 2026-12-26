// =====================================================================
// ORBITO — NOTIFICATIONS MODULE (js/notifications.js)
// Fetches notifications, unread badge count, marks read via RPC, and
// subscribes live to INSERT events for the signed-in user.
// =====================================================================

import { supabase } from './supabase.js';
import { NOTIFICATIONS_PAGE_SIZE } from './config.js';

export async function fetchUnreadCount(myId) {
  try {
    const { count, error } = await supabase
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', myId)
      .is('read_at', null);

    if (error) {
      console.error('[orbito:notifications] fetchUnreadCount:', error);
      return 0;
    }
    return count || 0;
  } catch (err) {
    console.error('[orbito:notifications] fetchUnreadCount exception:', err);
    return 0;
  }
}

export async function fetchNotifications(myId, offset = 0) {
  try {
    const { data, error } = await supabase
      .from('notifications')
      .select(`
        id, type, post_id, created_at, read_at,
        actor:profiles!notifications_actor_id_fkey(id, username, display_name, avatar_url),
        post:posts!notifications_post_id_fkey(id, kind, title, body)
      `)
      .eq('user_id', myId)
      .order('created_at', { ascending: false })
      .range(offset, offset + NOTIFICATIONS_PAGE_SIZE - 1);

    if (error) {
      console.error('[orbito:notifications] fetchNotifications:', error);
      return { items: [], hasMore: false, error: 'Could not load notifications.' };
    }

    const list = data || [];
    return { items: list, hasMore: list.length === NOTIFICATIONS_PAGE_SIZE, error: null };
  } catch (err) {
    console.error('[orbito:notifications] fetchNotifications exception:', err);
    return { items: [], hasMore: false, error: 'Network problem loading notifications.' };
  }
}

export async function markAllNotificationsRead() {
  try {
    const { error } = await supabase.rpc('mark_notifications_read');
    if (error) {
      console.error('[orbito:notifications] markAllNotificationsRead:', error);
      return { error };
    }
    return { error: null };
  } catch (err) {
    console.error('[orbito:notifications] markAllNotificationsRead exception:', err);
    return { error: err };
  }
}

export function subscribeNotifications(myId, onInsert) {
  const channelName = `orbito-notifications-${myId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const channel = supabase
    .channel(channelName)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${myId}`,
      },
      (payload) => {
        if (onInsert) onInsert(payload.new);
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}
