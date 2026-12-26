// =====================================================================
// ORBITO — REAL-TIME DIRECT MESSAGES (js/messages.js)
// Uses the shared public.messages table, get_conversations(), and
// mark_read() RPCs with Realtime updates (interoperable with Nikola Chat).
// =====================================================================

import { supabase } from './supabase.js';

export const MAX_DM_LENGTH = 4000;

export async function fetchConversations() {
  try {
    const { data, error } = await supabase.rpc('get_conversations');
    if (error) {
      console.error('[orbito:messages] get_conversations:', error);
      return { conversations: [], error: 'Could not load conversations.' };
    }
    return { conversations: data || [], error: null };
  } catch (err) {
    console.error('[orbito:messages] get_conversations exception:', err);
    return { conversations: [], error: 'Network problem loading messages.' };
  }
}

export async function fetchUnreadMessagesCount(myId) {
  try {
    const { count, error } = await supabase
      .from('messages')
      .select('id', { count: 'exact', head: true })
      .eq('recipient_id', myId)
      .is('read_at', null);

    if (error) {
      console.error('[orbito:messages] fetchUnreadMessagesCount:', error);
      return 0;
    }
    return count || 0;
  } catch (err) {
    console.error('[orbito:messages] fetchUnreadMessagesCount exception:', err);
    return 0;
  }
}

export async function fetchChatMessages(myId, partnerId, limit = 60) {
  try {
    const { data, error } = await supabase
      .from('messages')
      .select('id, sender_id, recipient_id, body, audio_url, audio_duration_ms, created_at, read_at')
      .or(
        `and(sender_id.eq.${myId},recipient_id.eq.${partnerId}),and(sender_id.eq.${partnerId},recipient_id.eq.${myId})`
      )
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(limit);

    if (error) {
      console.error('[orbito:messages] fetchChatMessages:', error);
      return { messages: [], error: 'Could not load chat history.' };
    }
    return { messages: (data || []).reverse(), error: null };
  } catch (err) {
    console.error('[orbito:messages] fetchChatMessages exception:', err);
    return { messages: [], error: 'Network problem loading chat.' };
  }
}

export async function sendMessage(myId, partnerId, body) {
  const clean = String(body || '').trim();
  if (!clean) return { message: null, error: 'Message cannot be empty.' };
  if (clean.length > MAX_DM_LENGTH) {
    return { message: null, error: `Messages can be up to ${MAX_DM_LENGTH} characters.` };
  }

  try {
    const { data, error } = await supabase
      .from('messages')
      .insert({
        sender_id: myId,
        recipient_id: partnerId,
        body: clean,
      })
      .select('id, sender_id, recipient_id, body, audio_url, audio_duration_ms, created_at, read_at')
      .single();

    if (error) {
      console.error('[orbito:messages] sendMessage:', error);
      return { message: null, error: 'Could not send message.' };
    }
    return { message: data, error: null };
  } catch (err) {
    console.error('[orbito:messages] sendMessage exception:', err);
    return { message: null, error: 'Network problem sending message.' };
  }
}

export async function markConversationRead(partnerId) {
  try {
    const { error } = await supabase.rpc('mark_read', { other: partnerId });
    if (error) {
      console.error('[orbito:messages] mark_read:', error);
      return { error };
    }
    return { error: null };
  } catch (err) {
    console.error('[orbito:messages] mark_read exception:', err);
    return { error: err };
  }
}

/**
 * Subscribe to live message INSERTs & read-receipt UPDATEs for the signed-in user.
 */
export function subscribeMessages(myId, { onInsert, onUpdate } = {}) {
  const channelName = `orbito-messages-${myId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const channel = supabase
    .channel(channelName)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: `recipient_id=eq.${myId}`,
      },
      (payload) => {
        if (onInsert) onInsert(payload.new);
      }
    )
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'messages',
        filter: `sender_id=eq.${myId}`,
      },
      (payload) => {
        if (onUpdate) onUpdate(payload.new);
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}
