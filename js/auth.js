// =====================================================================
// ORBITO — AUTHENTICATION MODULE (js/auth.js)
// Username + password mapped behind the scenes to <username>@nikola.local
// (shared with Nikola Chat). No email is ever shown to the user.
// =====================================================================

import { supabase, supabaseConfigured } from './supabase.js';
import { EMAIL_DOMAIN } from './config.js';

const USERNAME_RE = /^[a-z0-9_]{3,20}$/;

export function normalizeUsername(raw) {
  return String(raw || '').trim().toLowerCase();
}

export function usernameToEmail(username) {
  return `${normalizeUsername(username)}@${EMAIL_DOMAIN}`;
}

export function extractUsernameFromUser(user) {
  if (!user || !user.email) return '';
  return user.email.split('@')[0].toLowerCase();
}

export function validateAuthInput({ mode, username, password, confirmPassword }) {
  const cleanUser = normalizeUsername(username);
  if (!USERNAME_RE.test(cleanUser)) {
    return 'Username must be 3–20 characters: lowercase letters, numbers, or underscore.';
  }
  if (String(password || '').length < 6) {
    return 'Password must be at least 6 characters.';
  }
  if (mode === 'signup' && password !== confirmPassword) {
    return 'Passwords do not match.';
  }
  return null;
}

function mapAuthError(error, mode) {
  console.error('[orbito:auth]', error);

  const code = String(error?.code || '').toLowerCase();
  const msg = String(error?.message || '').toLowerCase();
  const status = error?.status;

  if (msg.includes('failed to fetch') || msg.includes('network') || status === 0) {
    return 'Network problem — please check your connection and try again.';
  }
  if (code === 'over_email_send_rate_limit' || msg.includes('email rate limit')) {
    return 'Email confirmation is still ON in Supabase. Turn off "Confirm email" in Authentication > Providers > Email.';
  }
  if (msg.includes('rate limit') || status === 429) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  if (code === 'email_not_confirmed' || msg.includes('email not confirmed')) {
    return 'Turn off "Confirm email" in Supabase Authentication settings to sign in with usernames.';
  }
  if (code === 'weak_password' || msg.includes('password should be')) {
    return 'Password is too weak. Use at least 6 characters.';
  }
  if (code === 'signup_disabled' || msg.includes('signups not allowed')) {
    return 'Sign ups are currently disabled.';
  }
  if (
    mode === 'signup' &&
    (code === 'user_already_exists' ||
      msg.includes('already registered') ||
      msg.includes('already exists') ||
      status === 422)
  ) {
    return 'That username is already taken.';
  }
  if (
    code === 'invalid_credentials' ||
    msg.includes('invalid login credentials') ||
    status === 400
  ) {
    return mode === 'signup'
      ? 'Could not create account. Try a different username.'
      : 'Username or password is incorrect.';
  }
  return mode === 'signup'
    ? 'Could not create account. Please try again.'
    : 'Could not sign in. Please try again.';
}

export async function getCurrentSession() {
  if (!supabaseConfigured || !supabase) {
    return { session: null, error: null };
  }
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) {
      console.error('[orbito:auth] getSession:', error);
      return { session: null, error };
    }
    return { session: data?.session || null, error: null };
  } catch (err) {
    console.error('[orbito:auth] getSession exception:', err);
    return { session: null, error: err };
  }
}

export async function signUpWithUsername(username, password) {
  if (!supabaseConfigured || !supabase) {
    return { user: null, session: null, error: 'Supabase is not configured in js/config.js.' };
  }
  const email = usernameToEmail(username);
  try {
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) {
      return { user: null, session: null, error: mapAuthError(error, 'signup') };
    }
    if (data?.user && !data?.session) {
      return {
        user: null,
        session: null,
        error: 'Account created, but email confirmation is enabled in Supabase. Turn it off in Auth > Providers > Email.',
      };
    }
    return { user: data?.user || null, session: data?.session || null, error: null };
  } catch (err) {
    return { user: null, session: null, error: mapAuthError(err, 'signup') };
  }
}

export async function signInWithUsername(username, password) {
  if (!supabaseConfigured || !supabase) {
    return { user: null, session: null, error: 'Supabase is not configured in js/config.js.' };
  }
  const email = usernameToEmail(username);
  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      return { user: null, session: null, error: mapAuthError(error, 'login') };
    }
    return { user: data?.user || null, session: data?.session || null, error: null };
  } catch (err) {
    return { user: null, session: null, error: mapAuthError(err, 'login') };
  }
}

export async function signOutUser() {
  if (!supabaseConfigured || !supabase) return { error: null };
  try {
    const { error } = await supabase.auth.signOut();
    if (error) {
      console.error('[orbito:auth] signOut:', error);
      return { error: 'Could not log out cleanly.' };
    }
    return { error: null };
  } catch (err) {
    console.error('[orbito:auth] signOut exception:', err);
    return { error: 'Network problem while logging out.' };
  }
}

export function onAuthStateChange(callback) {
  if (!supabaseConfigured || !supabase) return () => {};
  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    callback(event, session);
  });
  return () => data?.subscription?.unsubscribe();
}
