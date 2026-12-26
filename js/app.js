// =====================================================================
// ORBITO — MAIN APPLICATION ENTRY POINT (js/app.js)
// Routes: #/login, #/home, #/search, #/messages, #/notifications,
//         #/u/<username>, #/post/<id>, #/new/text, #/new/photo,
//         #/new/blog, #/edit-profile
// =====================================================================

import { supabaseConfigured } from './supabase.js';
import {
  FEED_PAGE_SIZE,
  COMMENTS_PAGE_SIZE,
  SEARCH_DEBOUNCE_MS,
  MAX_TEXT_LENGTH,
  MAX_CAPTION_LENGTH,
  MAX_STORY_CAPTION_LENGTH,
  MAX_BLOG_TITLE_LENGTH,
  MAX_BLOG_BODY_LENGTH,
  MAX_COMMENT_LENGTH,
  MAX_DISPLAY_NAME_LENGTH,
  MAX_BIO_LENGTH,
  MAX_IMAGE_BYTES,
  MAX_STORY_VIDEO_BYTES,
  MAX_STORY_VIDEO_SECONDS,
  MAX_COVER_BYTES,
  MAX_AVATAR_BYTES,
  BLOG_DRAFT_KEY,
} from './config.js';
import {
  getCurrentSession,
  normalizeUsername,
  validateAuthInput,
  signUpWithUsername,
  signInWithUsername,
  signOutUser,
  onAuthStateChange,
} from './auth.js';
import {
  fetchProfileById,
  fetchProfileByUsername,
  fetchSuggestedUsers,
  checkIsFollowing,
  followUser,
  unfollowUser,
  fetchFollowersList,
  fetchFollowingList,
  searchPeople,
  updateOwnProfile,
} from './profiles.js';
import {
  fetchFeed,
  fetchPostById,
  createTextPost,
  createPhotoPost,
  createBlogPost,
  deletePost,
  setPostLike,
  setPostBookmark,
  fetchComments,
  addComment,
  deleteComment,
  searchPosts,
  subscribeNewPosts,
} from './posts.js';
import {
  fetchUnreadCount,
  fetchNotifications,
  markAllNotificationsRead,
  subscribeNotifications,
} from './notifications.js';
import {
  MAX_DM_LENGTH,
  fetchConversations,
  fetchUnreadMessagesCount,
  fetchChatMessages,
  sendMessage,
  markConversationRead,
  subscribeMessages,
} from './messages.js';
import {
  validateImageFile,
  validateVideoFile,
  createReliableImagePreview,
  formatBytes,
  getPostImageUrl,
} from './images.js';
import {
  STORY_BACKGROUNDS,
  fetchActiveStoryGroups,
  createPhotoStory,
  createVideoStory,
  createTextStory,
} from './stories.js';
import { getActiveTheme, applyTheme } from './themes.js';
import {
  addRoute,
  setNotFound,
  navigate,
  goBack,
  getPostShareUrl,
  startRouter,
} from './router.js';
import {
  el,
  icons,
  formatCount,
  formatRelativeTime,
  estimateReadMinutes,
  renderSafeMarkdown,
  renderAvatar,
  showToast,
  openSheet,
  closeSheet,
  openConfirmSheet,
  openCreatePostSheet,
  openThemePickerSheet,
  openStoryViewer,
  renderBottomNav,
  setBottomNavHidden,
  hideBottomNav,
  renderFeedSkeleton,
  renderEmptyState,
  renderPostCard,
} from './ui.js';

// Global app state
const state = {
  session: null,
  profile: null,
  homeFeed: 'discover',
  unreadCount: 0,
  unreadMessages: 0,
  activeChatPartnerId: null,
  activeNavTab: null,
  notifUnsub: null,
  msgUnsub: null,
  bellBadgeEl: null,
};

const screenRoot = document.getElementById('screen-root');

// Auto-hide bottom nav bar on scroll down, reappear on scroll up
let lastScrollTop = 0;
screenRoot.addEventListener(
  'scroll',
  () => {
    const currentTop = screenRoot.scrollTop;
    const delta = currentTop - lastScrollTop;

    if (currentTop <= 36) {
      setBottomNavHidden(false);
    } else if (delta > 12 && currentTop > 72) {
      setBottomNavHidden(true);
    } else if (delta < -12) {
      setBottomNavHidden(false);
    }

    lastScrollTop = Math.max(0, currentTop);
  },
  { passive: true }
);

function setScreen(content, { showNav = false, activeTab = null, withNavPad = true } = {}) {
  // Remove any leftover floating comment composer from post detail routes
  document.querySelectorAll('#app > .comment-composer').forEach((n) => n.remove());
  screenRoot.classList.toggle('screen-with-nav', showNav && withNavPad);
  screenRoot.replaceChildren(content);
  screenRoot.scrollTop = 0;
  lastScrollTop = 0;
  state.activeNavTab = showNav ? activeTab : null;

  if (showNav && state.profile) {
    renderBottomNav({
      activeTab,
      myUsername: state.profile.username,
      unreadMessages: state.unreadMessages,
      onNavigate: (route) => navigate(route),
      onCreate: () => openCreatePostSheet((route) => navigate(route)),
    });
  } else {
    hideBottomNav();
  }
}

function updateMessageBadgeUI() {
  const badge = document.querySelector('#bottom-nav .nav-badge');
  const msgBtn = document.querySelector('#bottom-nav .nav-tab[aria-label="Message"]');
  if (!msgBtn) return;
  if (state.unreadMessages > 0) {
    const txt = state.unreadMessages > 99 ? '99+' : String(state.unreadMessages);
    if (badge) {
      badge.textContent = txt;
    } else {
      msgBtn.appendChild(el('span', { className: 'nav-badge', text: txt }));
    }
  } else if (badge) {
    badge.remove();
  }
}

function updateBellBadgeUI() {
  if (!state.bellBadgeEl) return;
  const count = state.unreadCount;
  if (count > 0) {
    state.bellBadgeEl.textContent = count > 99 ? '99+' : String(count);
    state.bellBadgeEl.classList.remove('hidden');
  } else {
    state.bellBadgeEl.textContent = '';
    state.bellBadgeEl.classList.add('hidden');
  }
}

function teardownRealtime() {
  if (typeof state.notifUnsub === 'function') {
    state.notifUnsub();
    state.notifUnsub = null;
  }
  if (typeof state.msgUnsub === 'function') {
    state.msgUnsub();
    state.msgUnsub = null;
  }
}

function setupNotificationsRealtime() {
  teardownRealtime();
  if (!state.session?.user?.id) return;
  const myId = state.session.user.id;

  fetchUnreadCount(myId).then((count) => {
    state.unreadCount = count;
    updateBellBadgeUI();
  });

  fetchUnreadMessagesCount(myId).then((count) => {
    state.unreadMessages = count;
    updateMessageBadgeUI();
  });

  state.notifUnsub = subscribeNotifications(myId, () => {
    state.unreadCount += 1;
    updateBellBadgeUI();
  });

  state.msgUnsub = subscribeMessages(myId, {
    onInsert: (msg) => {
      if (state.activeChatPartnerId === msg.sender_id) return;
      state.unreadMessages += 1;
      updateMessageBadgeUI();
    },
  });
}

async function ensureAuthenticated() {
  if (!state.session) {
    navigate('/login', { replace: true });
    return false;
  }
  if (!state.profile) {
    const { profile } = await fetchProfileById(state.session.user.id);
    if (!profile) {
      showToast('Could not load your profile. Please sign in again.', 'error');
      await signOutUser();
      navigate('/login', { replace: true });
      return false;
    }
    state.profile = profile;
  }
  return true;
}

/* ---- Shared Card Interaction Handlers ---- */
function makePostHandlers() {
  return {
    onOpen: (postId) => navigate(`/post/${postId}`),
    onProfile: (username) => navigate(`/u/${username}`),
    onLike: async (post, btnEl, countEl) => {
      const nextLiked = !post.liked_by_me;
      const prevLikes = Number(post.likes_count || 0);
      post.liked_by_me = nextLiked;
      post.likes_count = Math.max(0, prevLikes + (nextLiked ? 1 : -1));

      btnEl.classList.toggle('liked', nextLiked);
      btnEl.setAttribute('aria-label', nextLiked ? 'Unlike post' : 'Like post');
      const isRail = btnEl.classList.contains('rail-btn');
      const iconNode = icons.heart(nextLiked, isRail ? 24 : 19);
      if (nextLiked) iconNode.classList.add('heart-pop');
      countEl.textContent = formatCount(post.likes_count);
      btnEl.replaceChildren(iconNode, countEl);

      const { error } = await setPostLike(state.session.user.id, post.id, nextLiked);
      if (error) {
        // Roll back
        post.liked_by_me = !nextLiked;
        post.likes_count = prevLikes;
        btnEl.classList.toggle('liked', !nextLiked);
        btnEl.setAttribute('aria-label', !nextLiked ? 'Unlike post' : 'Like post');
        countEl.textContent = formatCount(prevLikes);
        btnEl.replaceChildren(icons.heart(!nextLiked, isRail ? 24 : 19), countEl);
        showToast(error, 'error');
      }
    },
    onSave: async (post, btnEl) => {
      const nextSaved = !post.saved_by_me;
      post.saved_by_me = nextSaved;
      const isRail = btnEl.classList.contains('rail-btn');
      btnEl.classList.toggle('saved', nextSaved);
      btnEl.setAttribute('aria-label', nextSaved ? 'Remove bookmark' : 'Save post');
      btnEl.replaceChildren(icons.bookmark(nextSaved, isRail ? 21 : 19));

      const { error } = await setPostBookmark(state.session.user.id, post.id, nextSaved);
      if (error) {
        post.saved_by_me = !nextSaved;
        btnEl.classList.toggle('saved', !nextSaved);
        btnEl.replaceChildren(icons.bookmark(!nextSaved, isRail ? 21 : 19));
        showToast(error, 'error');
      } else {
        showToast(nextSaved ? 'Saved to bookmarks' : 'Removed from saved');
      }
    },
    onShare: async (post) => {
      const url = getPostShareUrl(post.id);
      const title = post.title || `Post by @${post.username} on Orbito`;
      if (window.OrbitoNative && typeof window.OrbitoNative.share === 'function') {
        window.OrbitoNative.share(title, url);
        return;
      }
      if (navigator.share) {
        try {
          await navigator.share({ title, url });
          return;
        } catch (err) {
          if (err?.name === 'AbortError') return;
        }
      }
      try {
        await navigator.clipboard.writeText(url);
        showToast('Link copied');
      } catch {
        const tmp = el('input', { value: url, style: 'position:fixed;opacity:0;' });
        document.body.appendChild(tmp);
        tmp.select();
        document.execCommand('copy');
        tmp.remove();
        showToast('Link copied');
      }
    },
  };
}

function formatChatTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/* =====================================================================
   SCREEN: LOGIN / SIGN UP (#/login)
   ===================================================================== */
function renderLoginScreen() {
  if (state.session) {
    navigate('/home', { replace: true });
    return;
  }

  let mode = 'login';

  const errorEl = el('div', { className: 'text-error hidden', role: 'alert' });
  const usernameInput = el('input', {
    className: 'input',
    type: 'text',
    name: 'username',
    placeholder: 'your_username',
    autocomplete: 'username',
    autocapitalize: 'none',
    spellcheck: 'false',
    required: true,
    maxlength: '20',
  });
  const passwordInput = el('input', {
    className: 'input',
    type: 'password',
    name: 'password',
    placeholder: 'At least 6 characters',
    autocomplete: 'current-password',
    required: true,
  });
  const confirmInput = el('input', {
    className: 'input',
    type: 'password',
    name: 'confirmPassword',
    placeholder: 'Repeat password',
    autocomplete: 'new-password',
  });

  const confirmField = el('div', { className: 'field hidden' }, [
    el('label', { className: 'field-label', text: 'Confirm password' }),
    confirmInput,
  ]);

  const submitBtn = el('button', {
    type: 'submit',
    className: 'btn btn-accent btn-block',
    text: 'Continue',
    style: 'margin-top:6px;',
  });

  const loginTab = el('button', {
    type: 'button',
    className: 'segmented-btn active',
    text: 'Log in',
    onClick: () => switchMode('login'),
  });
  const signupTab = el('button', {
    type: 'button',
    className: 'segmented-btn',
    text: 'Sign up',
    onClick: () => switchMode('signup'),
  });

  function switchMode(next) {
    mode = next;
    loginTab.classList.toggle('active', mode === 'login');
    signupTab.classList.toggle('active', mode === 'signup');
    confirmField.classList.toggle('hidden', mode !== 'signup');
    confirmInput.required = mode === 'signup';
    passwordInput.autocomplete = mode === 'signup' ? 'new-password' : 'current-password';
    submitBtn.textContent = mode === 'signup' ? 'Create account' : 'Continue';
    errorEl.classList.add('hidden');
  }

  function showError(msg) {
    errorEl.textContent = msg;
    errorEl.classList.remove('hidden');
  }

  const form = el('form', {
    className: 'auth-form',
    novalidate: true,
    onSubmit: async (e) => {
      e.preventDefault();
      errorEl.classList.add('hidden');

      const username = normalizeUsername(usernameInput.value);
      const password = passwordInput.value;
      const confirmPassword = confirmInput.value;

      const validationErr = validateAuthInput({ mode, username, password, confirmPassword });
      if (validationErr) {
        showError(validationErr);
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = mode === 'signup' ? 'Creating...' : 'Signing in...';

      const result = mode === 'signup'
        ? await signUpWithUsername(username, password)
        : await signInWithUsername(username, password);

      if (result.error) {
        submitBtn.disabled = false;
        submitBtn.textContent = mode === 'signup' ? 'Create account' : 'Continue';
        showError(result.error);
        return;
      }

      state.session = result.session;
      const { profile } = await fetchProfileById(result.session.user.id);
      state.profile = profile || {
        id: result.session.user.id,
        username,
        display_name: username,
        posts_count: 0,
        followers_count: 0,
        following_count: 0,
      };
      setupNotificationsRealtime();
      showToast(mode === 'signup' ? `Welcome to Orbito, @${username}!` : `Welcome back, @${username}`);
      navigate('/home', { replace: true });
    },
  }, [
    el('div', { className: 'field' }, [
      el('label', { className: 'field-label', text: 'Username' }),
      usernameInput,
    ]),
    el('div', { className: 'field' }, [
      el('label', { className: 'field-label', text: 'Password' }),
      passwordInput,
    ]),
    confirmField,
    errorEl,
    submitBtn,
  ]);

  const configWarning = !supabaseConfigured
    ? el('p', { className: 'text-error', style: 'text-align:center;', text: 'Configure Supabase URL & anon key in js/config.js first.' })
    : null;

  const screen = el('section', { className: 'auth-screen' }, [
    el('div', { className: 'auth-blob-a', 'aria-hidden': 'true' }),
    el('div', { className: 'auth-blob-b', 'aria-hidden': 'true' }),
    el('div', { className: 'auth-content' }, [
      el('div', { className: 'auth-hero' }, [
        el('div', { className: 'auth-logo-wrap' }, icons.logo(46, '#F0471F', '#FFFFFF')),
        el('h1', { className: 'auth-title', text: 'Orbito' }),
        el('p', { className: 'auth-subtitle', text: 'Share moments, thoughts, and stories in your orbit.' }),
      ]),
      el('div', { className: 'segmented segmented-full' }, [loginTab, signupTab]),
      configWarning,
      form,
      el('p', { className: 'auth-note', text: 'Use your Nikola Chat username & password, or create a new one.' }),
    ]),
  ]);

  setScreen(screen, { showNav: false });
}

/* =====================================================================
   SCREEN: HOME FEED (#/home)
   ===================================================================== */
async function renderHomeScreen() {
  if (!(await ensureAuthenticated())) return;

  let currentFeed = state.homeFeed;
  let posts = [];
  let loading = false;
  let hasMore = true;
  let pendingNewPosts = 0;
  let observer = null;
  let postsUnsub = null;
  const postHandlers = makePostHandlers();

  const bellBadge = el('span', { className: 'bell-badge hidden' });
  state.bellBadgeEl = bellBadge;
  updateBellBadgeUI();

  const titleEl = el('h1', {
    className: 'page-title',
    text: currentFeed === 'discover' ? 'Discover' : 'Following',
  });

  const followingBtn = el('button', {
    type: 'button',
    className: `segmented-btn${currentFeed === 'following' ? ' active' : ''}`,
    text: 'Following',
    onClick: () => switchFeed('following'),
  });
  const discoverBtn = el('button', {
    type: 'button',
    className: `segmented-btn${currentFeed === 'discover' ? ' active' : ''}`,
    text: 'Discover',
    onClick: () => switchFeed('discover'),
  });

  const peopleRow = el('div', { className: 'people-row', 'aria-label': 'Suggested people' });
  const newPostsPill = el('button', {
    type: 'button',
    className: 'new-posts-pill hidden',
    onClick: () => refreshFeed(),
  });
  const pillWrap = el('div', { style: 'display:flex;justify-content:center;' }, newPostsPill);

  const feedList = el('div', { className: 'feed-list' });
  const sentinel = el('div', { className: 'feed-sentinel' });

  const refreshBtn = el('button', {
    type: 'button',
    className: 'icon-btn',
    'aria-label': 'Refresh feed',
    onClick: () => refreshFeed(),
  }, icons.refresh());

  const themeBtn = el('button', {
    type: 'button',
    className: 'icon-btn',
    'aria-label': 'Switch theme',
    onClick: () => openThemePickerSheet(),
  }, icons.palette());

  const screen = el('section', {}, [
    el('header', { className: 'home-topbar' }, [
      el('div', { className: 'home-brand-row' }, [
        el('button', {
          type: 'button',
          'aria-label': 'Open my profile',
          onClick: () => navigate(`/u/${state.profile.username}`),
        }, renderAvatar({
          url: state.profile.avatar_url,
          name: state.profile.display_name,
          username: state.profile.username,
          size: 'md',
        })),
        el('span', { className: 'home-brand-name', text: 'Orbito' }),
      ]),
      el('div', { style: 'display:flex;align-items:center;gap:8px;' }, [
        themeBtn,
        refreshBtn,
        el('button', {
          type: 'button',
          className: 'icon-btn',
          'aria-label': 'Notifications',
          onClick: () => navigate('/notifications'),
        }, [icons.bell(), bellBadge]),
      ]),
    ]),
    el('div', { className: 'home-header' }, [titleEl]),
    el('div', { className: 'home-switch-wrap' }, [
      el('div', { className: 'segmented' }, [followingBtn, discoverBtn]),
    ]),
    peopleRow,
    pillWrap,
    feedList,
    sentinel,
  ]);

  setScreen(screen, { showNav: true, activeTab: 'home' });

  // Populate Stories + Suggested People Row
  async function loadPeopleRow() {
    const [{ myGroup, groups: storyGroups }, { users: suggested }] = await Promise.all([
      fetchActiveStoryGroups(state.session.user.id),
      fetchSuggestedUsers(12),
    ]);

    const viewerGroups = myGroup ? [myGroup, ...storyGroups] : [...storyGroups];
    const items = [];

    // 1. Your Story chip
    const myStoryAvatar = el('span', { className: 'story-avatar-wrap' }, [
      myGroup
        ? renderAvatar({
            url: state.profile.avatar_url,
            name: state.profile.display_name,
            username: state.profile.username,
            size: 'lg',
            ring: true,
          })
        : renderAvatar({
            url: state.profile.avatar_url,
            name: state.profile.display_name,
            username: state.profile.username,
            size: 'lg',
          }),
      el('span', { className: 'story-plus-badge' }, icons.plus(13)),
    ]);

    items.push(
      el('button', {
        type: 'button',
        className: 'person-chip',
        onClick: () => {
          if (myGroup) {
            openSheet({
              title: 'Your story',
              body: [
                el('button', {
                  type: 'button',
                  className: 'btn btn-accent btn-block',
                  text: 'View your story',
                  onClick: () => {
                    closeSheet();
                    openStoryViewer({
                      groups: viewerGroups,
                      startGroupIndex: 0,
                      myId: state.session.user.id,
                      onProfile: (u) => navigate(`/u/${u}`),
                      onDeleted: () => loadPeopleRow(),
                      onClosed: () => loadPeopleRow(),
                    });
                  },
                }),
                el('button', {
                  type: 'button',
                  className: 'btn btn-surface btn-block',
                  text: 'Add to your story',
                  onClick: () => {
                    closeSheet();
                    navigate('/new/story');
                  },
                }),
              ],
            });
          } else {
            navigate('/new/story');
          }
        },
      }, [
        myStoryAvatar,
        el('span', { className: 'person-chip-name', text: myGroup ? 'Your story' : 'Add story' }),
      ])
    );

    // 2. Active stories from other people
    const shownIds = new Set([state.session.user.id]);
    storyGroups.forEach((group, idx) => {
      shownIds.add(group.author_id);
      const startIndex = myGroup ? idx + 1 : idx;
      items.push(
        el('button', {
          type: 'button',
          className: 'person-chip',
          onClick: () => {
            openStoryViewer({
              groups: viewerGroups,
              startGroupIndex: startIndex,
              myId: state.session.user.id,
              onProfile: (u) => navigate(`/u/${u}`),
              onDeleted: () => loadPeopleRow(),
              onClosed: () => loadPeopleRow(),
            });
          },
        }, [
          renderAvatar({
            url: group.avatar_url,
            name: group.display_name,
            username: group.username,
            size: 'lg',
            ring: true,
            seen: !group.hasUnseen,
          }),
          el('span', { className: 'person-chip-name', text: group.display_name || group.username }),
        ])
      );
    });

    // 3. Suggested people without active stories
    suggested.forEach((user) => {
      if (shownIds.has(user.id)) return;
      items.push(
        el('button', {
          type: 'button',
          className: 'person-chip',
          onClick: () => navigate(`/u/${user.username}`),
        }, [
          renderAvatar({
            url: user.avatar_url,
            name: user.display_name,
            username: user.username,
            size: 'lg',
            ring: true,
            seen: true,
          }),
          el('span', { className: 'person-chip-name', text: user.display_name || user.username }),
        ])
      );
    });

    peopleRow.replaceChildren(...items);
  }

  function renderEmptyFeed() {
    if (currentFeed === 'following') {
      feedList.replaceChildren(
        renderEmptyState({
          icon: icons.profile(false),
          title: 'Your orbit is quiet',
          desc: 'Follow some people to see their photos, thoughts, and blogs here.',
          actionLabel: 'Explore Discover',
          onAction: () => switchFeed('discover'),
        })
      );
    } else {
      feedList.replaceChildren(
        renderEmptyState({
          icon: icons.plus(26),
          title: 'No posts yet',
          desc: 'Be the first to share something with Orbito!',
          actionLabel: 'Create first post',
          onAction: () => openCreatePostSheet((route) => navigate(route)),
        })
      );
    }
  }

  async function loadMore(reset = false) {
    if (loading || (!hasMore && !reset)) return;
    loading = true;

    if (reset) {
      posts = [];
      hasMore = true;
      pendingNewPosts = 0;
      newPostsPill.classList.add('hidden');
      feedList.replaceChildren(renderFeedSkeleton(2));
      sentinel.replaceChildren();
    } else {
      sentinel.replaceChildren(el('div', { className: 'spinner' }));
    }

    const cursor = !reset && posts.length ? posts[posts.length - 1].created_at : null;
    const { posts: batch, error } = await fetchFeed({
      feed: currentFeed,
      before: cursor,
      limit: FEED_PAGE_SIZE,
    });

    loading = false;

    if (error) {
      if (reset) {
        feedList.replaceChildren(
          renderEmptyState({
            icon: icons.refresh(),
            title: 'Couldn’t load feed',
            desc: error,
            actionLabel: 'Try again',
            onAction: () => refreshFeed(),
          })
        );
      } else {
        showToast(error, 'error');
      }
      sentinel.replaceChildren();
      return;
    }

    if (reset) feedList.replaceChildren();

    posts = posts.concat(batch);
    hasMore = batch.length === FEED_PAGE_SIZE;

    if (posts.length === 0) {
      renderEmptyFeed();
      sentinel.replaceChildren();
      return;
    }

    const frag = document.createDocumentFragment();
    batch.forEach((post) => frag.appendChild(renderPostCard(post, postHandlers)));
    feedList.appendChild(frag);

    sentinel.replaceChildren(
      hasMore ? el('div', { className: 'spinner', style: 'opacity:.35;' }) : el('span', { text: 'You’re all caught up' })
    );
  }

  function refreshFeed() {
    loadPeopleRow();
    loadMore(true);
  }

  function switchFeed(next) {
    if (next === currentFeed) return;
    currentFeed = next;
    state.homeFeed = next;
    titleEl.textContent = next === 'discover' ? 'Discover' : 'Following';
    followingBtn.classList.toggle('active', next === 'following');
    discoverBtn.classList.toggle('active', next === 'discover');
    loadMore(true);
  }

  // Infinite scroll observer
  observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting) && hasMore && !loading && posts.length > 0) {
        loadMore(false);
      }
    },
    { root: screenRoot, rootMargin: '260px' }
  );
  observer.observe(sentinel);

  // Realtime "New posts" pill on Discover
  postsUnsub = subscribeNewPosts((newPost) => {
    if (currentFeed === 'discover' && newPost?.author_id !== state.session?.user?.id) {
      pendingNewPosts += 1;
      newPostsPill.textContent = pendingNewPosts === 1 ? '1 new post · Tap to load' : `${pendingNewPosts} new posts · Tap to load`;
      newPostsPill.classList.remove('hidden');
    }
  });

  loadPeopleRow();
  await loadMore(true);

  return () => {
    if (observer) observer.disconnect();
    if (postsUnsub) postsUnsub();
    state.bellBadgeEl = null;
  };
}

/* =====================================================================
   SCREEN: SEARCH (#/search)
   ===================================================================== */
async function renderSearchScreen() {
  if (!(await ensureAuthenticated())) return;

  let tab = 'people';
  let timer = null;
  const postHandlers = makePostHandlers();

  const input = el('input', {
    type: 'search',
    className: 'input',
    placeholder: 'Search people or posts...',
    'aria-label': 'Search people or posts',
  });

  const clearBtn = el('button', {
    type: 'button',
    className: 'search-clear-btn hidden',
    'aria-label': 'Clear search',
    onClick: () => {
      input.value = '';
      clearBtn.classList.add('hidden');
      runSearch();
      input.focus();
    },
  }, icons.close(16));

  const peopleTabBtn = el('button', {
    type: 'button',
    className: 'underline-tab active',
    text: 'People',
    onClick: () => switchTab('people'),
  });
  const postsTabBtn = el('button', {
    type: 'button',
    className: 'underline-tab',
    text: 'Posts',
    onClick: () => switchTab('posts'),
  });

  const resultsBox = el('div', { style: 'padding-top:12px;' });

  function renderInitialHint() {
    resultsBox.replaceChildren(
      renderEmptyState({
        icon: icons.search(false),
        title: 'Find your orbit',
        desc: 'Type a name, @username, or keyword to discover people and posts.',
      })
    );
  }

  function switchTab(next) {
    tab = next;
    peopleTabBtn.classList.toggle('active', tab === 'people');
    postsTabBtn.classList.toggle('active', tab === 'posts');
    runSearch();
  }

  async function runSearch() {
    const q = input.value.trim();
    clearBtn.classList.toggle('hidden', !q);
    if (!q) {
      renderInitialHint();
      return;
    }

    resultsBox.replaceChildren(el('div', { className: 'skeleton skeleton-row' }), el('div', { className: 'skeleton skeleton-row' }));

    if (tab === 'people') {
      const { users, error } = await searchPeople(q, state.session.user.id);
      if (error) {
        resultsBox.replaceChildren(renderEmptyState({ icon: icons.search(false), title: 'Search failed', desc: error }));
        return;
      }
      if (!users.length) {
        resultsBox.replaceChildren(renderEmptyState({ icon: icons.profile(false), title: 'No people found', desc: `No accounts matched "${q}".` }));
        return;
      }

      const list = el('div');
      users.forEach((user) => {
        let following = Boolean(user.is_following);
        const followBtn = el('button', {
          type: 'button',
          className: `btn btn-sm ${following ? 'btn-surface' : 'btn-accent'}`,
          text: following ? 'Following' : 'Follow',
          onClick: async (e) => {
            e.stopPropagation();
            if (following) {
              openConfirmSheet({
                title: `Unfollow @${user.username}?`,
                confirmLabel: 'Unfollow',
                danger: true,
                onConfirm: async () => {
                  following = false;
                  followBtn.className = 'btn btn-sm btn-accent';
                  followBtn.textContent = 'Follow';
                  const { error: err } = await unfollowUser(state.session.user.id, user.id);
                  if (err) {
                    following = true;
                    followBtn.className = 'btn btn-sm btn-surface';
                    followBtn.textContent = 'Following';
                    showToast(err, 'error');
                  }
                },
              });
            } else {
              following = true;
              followBtn.className = 'btn btn-sm btn-surface';
              followBtn.textContent = 'Following';
              const { error: err } = await followUser(state.session.user.id, user.id);
              if (err) {
                following = false;
                followBtn.className = 'btn btn-sm btn-accent';
                followBtn.textContent = 'Follow';
                showToast(err, 'error');
              }
            }
          },
        });

        list.appendChild(
          el('div', { className: 'list-row', onClick: () => navigate(`/u/${user.username}`) }, [
            renderAvatar({ url: user.avatar_url, name: user.display_name, username: user.username, size: 'md', ring: true }),
            el('div', { className: 'list-row-main' }, [
              el('div', { className: 'list-row-title', text: user.display_name || user.username }),
              el('div', { className: 'list-row-sub', text: `@${user.username}` }),
            ]),
            followBtn,
          ])
        );
      });
      resultsBox.replaceChildren(list);
    } else {
      const { posts, error } = await searchPosts(q, state.session.user.id);
      if (error) {
        resultsBox.replaceChildren(renderEmptyState({ icon: icons.search(false), title: 'Search failed', desc: error }));
        return;
      }
      if (!posts.length) {
        resultsBox.replaceChildren(renderEmptyState({ icon: icons.blog(), title: 'No posts found', desc: `No posts matched "${q}".` }));
        return;
      }
      const list = el('div', { className: 'feed-list' });
      posts.forEach((p) => list.appendChild(renderPostCard(p, postHandlers)));
      resultsBox.replaceChildren(list);
    }
  }

  input.addEventListener('input', () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(runSearch, SEARCH_DEBOUNCE_MS);
  });

  const screen = el('section', {}, [
    el('div', { className: 'search-bar-wrap' }, [
      el('div', { className: 'search-input-box' }, [
        el('span', { className: 'search-icon' }, icons.search(false)),
        input,
        clearBtn,
      ]),
    ]),
    el('div', { className: 'underline-tabs' }, [peopleTabBtn, postsTabBtn]),
    resultsBox,
  ]);

  renderInitialHint();
  setScreen(screen, { showNav: true, activeTab: 'search' });

  return () => {
    window.clearTimeout(timer);
  };
}

/* =====================================================================
   SCREEN: MESSAGES INBOX (#/messages)
   Real 1-to-1 conversations backed by public.messages (shared w/ Nikola Chat)
   ===================================================================== */
async function renderMessagesScreen() {
  if (!(await ensureAuthenticated())) return;

  const listWrap = el('div');
  let liveUnsub = null;

  function openNewChatSheet() {
    const searchInput = el('input', {
      type: 'search',
      className: 'input',
      placeholder: 'Search username or name...',
      style: 'border-radius:var(--radius-pill);',
    });
    const resultsEl = el('div', { style: 'min-height:120px;' }, [
      el('p', { className: 'text-muted', style: 'text-align:center;padding:24px 0;font-size:14px;', text: 'Loading people...' }),
    ]);

    function renderUsers(users) {
      if (!users.length) {
        resultsEl.replaceChildren(
          el('p', { className: 'text-muted', style: 'text-align:center;padding:24px 0;font-size:14px;', text: 'No users found.' })
        );
        return;
      }
      resultsEl.replaceChildren(
        ...users.map((u) =>
          el('div', {
            className: 'list-row',
            onClick: () => {
              closeSheet();
              navigate(`/chat/${u.username}`);
            },
          }, [
            renderAvatar({ url: u.avatar_url, name: u.display_name, username: u.username, size: 'md', ring: true }),
            el('div', { className: 'list-row-main' }, [
              el('div', { className: 'list-row-title', text: u.display_name || u.username }),
              el('div', { className: 'list-row-sub', text: `@${u.username}` }),
            ]),
          ])
        )
      );
    }

    let timer = null;
    searchInput.addEventListener('input', () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(async () => {
        const q = searchInput.value.trim();
        if (!q) {
          const { users } = await fetchSuggestedUsers(15);
          renderUsers(users);
          return;
        }
        const { users } = await searchPeople(q, state.session.user.id);
        renderUsers(users);
      }, 220);
    });

    openSheet({
      title: 'New message',
      body: [searchInput, resultsEl],
    });

    fetchSuggestedUsers(15).then(({ users }) => renderUsers(users));
    window.setTimeout(() => searchInput.focus(), 60);
  }

  async function loadConversations() {
    const { conversations, error } = await fetchConversations();
    if (error) {
      listWrap.replaceChildren(
        renderEmptyState({ icon: icons.message(false), title: 'Couldn’t load messages', desc: error, actionLabel: 'Retry', onAction: loadConversations })
      );
      return;
    }

    state.unreadMessages = conversations.reduce((sum, c) => sum + Number(c.unread || 0), 0);
    updateMessageBadgeUI();

    if (!conversations.length) {
      listWrap.replaceChildren(
        renderEmptyState({
          icon: icons.message(false),
          title: 'No messages yet',
          desc: 'Start a real-time chat with anyone on Orbito or Nikola Chat.',
          actionLabel: 'New message',
          onAction: openNewChatSheet,
        })
      );
      return;
    }

    const frag = document.createDocumentFragment();
    conversations.forEach((c) => {
      const unread = Number(c.unread || 0);
      const previewText = c.last_audio_url && !c.last_body
        ? 'Voice message'
        : `${c.last_sender === state.session.user.id ? 'You: ' : ''}${c.last_body || ''}`;

      frag.appendChild(
        el('div', {
          className: `list-row${unread > 0 ? ' unread' : ''}`,
          onClick: () => navigate(`/chat/${c.partner_username}`),
        }, [
          renderAvatar({
            url: c.partner_avatar_url,
            name: c.partner_display_name,
            username: c.partner_username,
            size: 'md',
            ring: unread > 0,
          }),
          el('div', { className: 'list-row-main' }, [
            el('div', { className: 'list-row-title', text: c.partner_display_name || c.partner_username }),
            el('div', { className: 'list-row-sub', text: previewText }),
          ]),
          el('div', { className: 'convo-meta-col' }, [
            el('span', { className: 'convo-time', text: formatRelativeTime(c.last_at) }),
            unread > 0 ? el('span', { className: 'convo-unread-pill', text: unread > 99 ? '99+' : String(unread) }) : null,
          ]),
        ])
      );
    });
    listWrap.replaceChildren(frag);
  }

  const screen = el('section', {}, [
    el('header', { className: 'home-topbar' }, [
      el('h1', { className: 'page-title', text: 'Messages' }),
      el('button', {
        type: 'button',
        className: 'icon-btn',
        'aria-label': 'Start new message',
        style: 'background:var(--accent-soft);color:var(--accent);',
        onClick: openNewChatSheet,
      }, icons.plus(20)),
    ]),
    listWrap,
  ]);

  setScreen(screen, { showNav: true, activeTab: 'messages' });
  listWrap.replaceChildren(
    el('div', { className: 'skeleton skeleton-row', style: 'margin-top:10px;' }),
    el('div', { className: 'skeleton skeleton-row' })
  );

  await loadConversations();

  liveUnsub = subscribeMessages(state.session.user.id, {
    onInsert: () => loadConversations(),
  });

  return () => {
    if (liveUnsub) liveUnsub();
  };
}

/* =====================================================================
   SCREEN: 1-TO-1 CHAT (#/chat/:username)
   ===================================================================== */
async function renderChatScreen({ params }) {
  if (!(await ensureAuthenticated())) return;

  const partnerUsername = String(params.username || '').toLowerCase();
  const { profile: partner, error } = await fetchProfileByUsername(partnerUsername);

  if (error || !partner || partner.id === state.session.user.id) {
    setScreen(
      el('section', {}, [
        el('header', { className: 'sub-header' }, [
          el('button', { type: 'button', className: 'icon-btn', onClick: () => goBack('/messages') }, icons.back()),
          el('h1', { className: 'sub-header-title', text: 'Chat' }),
          el('div', { className: 'sub-header-spacer' }),
        ]),
        renderEmptyState({
          icon: icons.message(false),
          title: 'Cannot open chat',
          desc: partner?.id === state.session.user.id ? 'You cannot message yourself.' : (error || `We couldn't find @${partnerUsername}.`),
          actionLabel: 'Back to Messages',
          onAction: () => navigate('/messages'),
        }),
      ]),
      { showNav: false, withNavPad: false }
    );
    return;
  }

  state.activeChatPartnerId = partner.id;
  const myId = state.session.user.id;
  const msgEls = new Map();
  let chatUnsub = null;

  const messagesScroll = el('div', { className: 'chat-messages-scroll' }, [
    el('div', { className: 'spinner', style: 'margin:40px auto;' }),
  ]);

  const input = el('input', {
    type: 'text',
    className: 'input',
    placeholder: 'Type a message...',
    maxlength: String(MAX_DM_LENGTH),
    'aria-label': 'Message',
  });
  const sendBtn = el('button', {
    type: 'submit',
    className: 'icon-btn',
    style: 'background:var(--accent-fab);color:#fff;',
    'aria-label': 'Send message',
  }, icons.send());

  function buildBubble(m) {
    const isMe = m.sender_id === myId;
    const ticks = isMe
      ? el('span', { className: 'chat-ticks', text: m.read_at ? '✓✓' : '✓' })
      : null;

    const bubbleContent = [];
    if (m.body) bubbleContent.push(el('div', { text: m.body }));
    if (m.audio_url) {
      bubbleContent.push(el('audio', { controls: true, preload: 'metadata', src: m.audio_url }));
    }
    bubbleContent.push(
      el('div', { className: 'chat-bubble-meta' }, [
        el('span', { text: formatChatTime(m.created_at) }),
        ticks,
      ])
    );

    const row = el('div', { className: `chat-bubble-row ${isMe ? 'me' : 'them'}` }, [
      el('div', { className: 'chat-bubble' }, bubbleContent),
    ]);
    if (m.id != null) msgEls.set(m.id, row);
    return row;
  }

  function scrollToBottom() {
    messagesScroll.scrollTop = messagesScroll.scrollHeight;
  }

  const form = el('form', {
    className: 'chat-composer',
    onSubmit: async (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      input.value = '';
      sendBtn.disabled = true;

      const { message, error: sendErr } = await sendMessage(myId, partner.id, text);
      sendBtn.disabled = false;
      if (sendErr) {
        input.value = text;
        showToast(sendErr, 'error');
        return;
      }

      const empty = messagesScroll.querySelector('.empty-state');
      if (empty) empty.remove();
      if (!msgEls.has(message.id)) {
        messagesScroll.appendChild(buildBubble(message));
        scrollToBottom();
      }
      input.focus();
    },
  }, [input, sendBtn]);

  const chatScreen = el('section', { className: 'chat-screen' }, [
    el('header', { className: 'chat-header' }, [
      el('button', {
        type: 'button',
        className: 'icon-btn',
        'aria-label': 'Go back',
        onClick: () => goBack('/messages'),
      }, icons.back()),
      el('button', {
        type: 'button',
        className: 'chat-header-partner',
        onClick: () => navigate(`/u/${partner.username}`),
      }, [
        renderAvatar({ url: partner.avatar_url, name: partner.display_name, username: partner.username, size: 'md', ring: true }),
        el('div', { style: 'min-width:0;' }, [
          el('div', { className: 'list-row-title', text: partner.display_name || partner.username }),
          el('div', { className: 'list-row-sub', text: `@${partner.username}` }),
        ]),
      ]),
    ]),
    messagesScroll,
    form,
  ]);

  setScreen(chatScreen, { showNav: false, withNavPad: false });

  const { messages, error: loadErr } = await fetchChatMessages(myId, partner.id, 80);
  if (loadErr) {
    messagesScroll.replaceChildren(
      renderEmptyState({ icon: icons.message(false), title: 'Couldn’t load chat', desc: loadErr })
    );
  } else if (!messages.length) {
    messagesScroll.replaceChildren(
      renderEmptyState({
        icon: icons.message(false),
        title: `Say hi to ${partner.display_name || partner.username}!`,
        desc: `Start your conversation with @${partner.username}.`,
      })
    );
  } else {
    messagesScroll.replaceChildren(...messages.map(buildBubble));
    scrollToBottom();
  }

  // Mark partner's messages as read and refresh badge
  await markConversationRead(partner.id);
  state.unreadMessages = await fetchUnreadMessagesCount(myId);
  updateMessageBadgeUI();

  chatUnsub = subscribeMessages(myId, {
    onInsert: async (msg) => {
      if (msg.sender_id !== partner.id) return;
      const empty = messagesScroll.querySelector('.empty-state');
      if (empty) empty.remove();
      if (!msgEls.has(msg.id)) {
        messagesScroll.appendChild(buildBubble(msg));
        scrollToBottom();
      }
      await markConversationRead(partner.id);
    },
    onUpdate: (msg) => {
      if (msg.recipient_id === partner.id && msg.read_at && msgEls.has(msg.id)) {
        const tick = msgEls.get(msg.id).querySelector('.chat-ticks');
        if (tick) tick.textContent = '✓✓';
      }
    },
  });

  return () => {
    state.activeChatPartnerId = null;
    if (chatUnsub) chatUnsub();
  };
}

/* =====================================================================
   SCREEN: NOTIFICATIONS (#/notifications)
   ===================================================================== */
async function renderNotificationsScreen() {
  if (!(await ensureAuthenticated())) return;

  const listWrap = el('div');
  const screen = el('section', { className: 'screen-pad-bottom' }, [
    el('header', { className: 'sub-header' }, [
      el('button', { type: 'button', className: 'icon-btn', 'aria-label': 'Go back', onClick: () => goBack('/home') }, icons.back()),
      el('h1', { className: 'sub-header-title', text: 'Notifications' }),
      el('div', { className: 'sub-header-spacer' }),
    ]),
    listWrap,
  ]);

  setScreen(screen, { showNav: false, withNavPad: false });

  listWrap.replaceChildren(
    el('div', { className: 'skeleton skeleton-row', style: 'margin-top:14px;' }),
    el('div', { className: 'skeleton skeleton-row' })
  );

  const { items, error } = await fetchNotifications(state.session.user.id, 0);

  // Opening the screen marks all unread notifications as read
  markAllNotificationsRead().then(() => {
    state.unreadCount = 0;
    updateBellBadgeUI();
  });

  if (error) {
    listWrap.replaceChildren(renderEmptyState({ icon: icons.bell(), title: 'Couldn’t load notifications', desc: error }));
    return;
  }

  if (!items.length) {
    listWrap.replaceChildren(
      renderEmptyState({
        icon: icons.bell(),
        title: 'No notifications yet',
        desc: 'When people follow you, like, or comment on your posts, you’ll see it here.',
      })
    );
    return;
  }

  const frag = document.createDocumentFragment();
  items.forEach((n) => {
    const actorName = n.actor?.display_name || n.actor?.username || 'Someone';
    const isUnread = !n.read_at;

    let copy = `${actorName} interacted with you`;
    if (n.type === 'follow') copy = `${actorName} started following you`;
    if (n.type === 'like') copy = `${actorName} liked your post`;
    if (n.type === 'comment') {
      const preview = n.post?.title || n.post?.body?.slice(0, 42) || 'your post';
      copy = `${actorName} commented on "${preview}"`;
    }

    const row = el('div', {
      className: `list-row${isUnread ? ' unread' : ''}`,
      onClick: () => {
        if (n.type === 'follow' && n.actor?.username) {
          navigate(`/u/${n.actor.username}`);
        } else if (n.post_id) {
          navigate(`/post/${n.post_id}`);
        }
      },
    }, [
      renderAvatar({
        url: n.actor?.avatar_url,
        name: n.actor?.display_name,
        username: n.actor?.username,
        size: 'md',
        ring: isUnread,
      }),
      el('div', { className: 'list-row-main' }, [
        el('div', { className: 'list-row-text', text: copy }),
        el('div', { className: 'list-row-time', text: formatRelativeTime(n.created_at) }),
      ]),
    ]);

    frag.appendChild(row);
  });

  listWrap.replaceChildren(frag);
}

/* =====================================================================
   SCREEN: PROFILE (#/u/:username)
   ===================================================================== */
async function renderProfileScreen({ params }) {
  if (!(await ensureAuthenticated())) return;

  const targetUsername = String(params.username || '').toLowerCase();
  const isMe = targetUsername === state.profile.username;

  // Show loading skeleton immediately
  setScreen(
    el('section', {}, [
      el('div', { className: 'profile-cover-wrap' }),
      el('div', { style: 'padding:28px;text-align:center;' }, el('div', { className: 'spinner', style: 'margin:0 auto;' })),
    ]),
    { showNav: true, activeTab: isMe ? 'profile' : null }
  );

  const { profile, error } = await fetchProfileByUsername(targetUsername);
  if (error || !profile) {
    setScreen(
      el('section', {}, [
        el('header', { className: 'sub-header' }, [
          el('button', { type: 'button', className: 'icon-btn', onClick: () => goBack('/home') }, icons.back()),
          el('h1', { className: 'sub-header-title', text: 'Profile' }),
          el('div', { className: 'sub-header-spacer' }),
        ]),
        renderEmptyState({
          icon: icons.profile(false),
          title: 'User not found',
          desc: error || `We couldn't find @${targetUsername}.`,
          actionLabel: 'Back to Home',
          onAction: () => navigate('/home'),
        }),
      ]),
      { showNav: true, activeTab: null }
    );
    return;
  }

  if (isMe) state.profile = profile;

  let isFollowing = !isMe ? await checkIsFollowing(state.session.user.id, profile.id) : false;
  let activeTab = 'posts'; // 'posts' | 'photos' | 'blogs' | 'saved'
  const postHandlers = makePostHandlers();

  const followersValEl = el('span', { className: 'stat-value', text: formatCount(profile.followers_count) });
  const followingValEl = el('span', { className: 'stat-value', text: formatCount(profile.following_count) });
  const postsValEl = el('span', { className: 'stat-value', text: formatCount(profile.posts_count) });

  async function openFollowListSheet(kind) {
    openSheet({
      title: kind === 'followers' ? 'Followers' : 'Following',
      body: [el('div', { className: 'spinner', style: 'margin:18px auto;' })],
    });
    const res = kind === 'followers'
      ? await fetchFollowersList(profile.id)
      : await fetchFollowingList(profile.id);

    const rows = res.users.length
      ? res.users.map((u) =>
          el('div', {
            className: 'list-row',
            onClick: () => {
              closeSheet();
              navigate(`/u/${u.username}`);
            },
          }, [
            renderAvatar({ url: u.avatar_url, name: u.display_name, username: u.username, size: 'md', ring: true }),
            el('div', { className: 'list-row-main' }, [
              el('div', { className: 'list-row-title', text: u.display_name || u.username }),
              el('div', { className: 'list-row-sub', text: `@${u.username}` }),
            ]),
          ])
        )
      : [el('p', { className: 'text-muted', style: 'text-align:center;padding:20px 0;', text: kind === 'followers' ? 'No followers yet.' : 'Not following anyone yet.' })];

    openSheet({
      title: kind === 'followers' ? 'Followers' : 'Following',
      body: rows,
    });
  }

  let actionButtons;
  if (isMe) {
    actionButtons = el('div', { className: 'profile-actions' }, [
      el('button', { type: 'button', className: 'btn btn-accent', text: 'Edit profile', onClick: () => navigate('/edit-profile') }),
      el('button', {
        type: 'button',
        className: 'btn btn-surface',
        text: 'Log out',
        onClick: () => {
          openConfirmSheet({
            title: 'Log out of Orbito?',
            confirmLabel: 'Log out',
            danger: true,
            onConfirm: async () => {
              teardownRealtime();
              await signOutUser();
              state.session = null;
              state.profile = null;
              state.unreadCount = 0;
              navigate('/login', { replace: true });
            },
          });
        },
      }),
    ]);
  } else {
    const followBtn = el('button', {
      type: 'button',
      className: `btn ${isFollowing ? 'btn-surface' : 'btn-accent'}`,
      text: isFollowing ? 'Following' : 'Follow',
      onClick: async () => {
        if (isFollowing) {
          openConfirmSheet({
            title: `Unfollow @${profile.username}?`,
            message: 'Their posts will stop appearing in your Following feed.',
            confirmLabel: 'Unfollow',
            danger: true,
            onConfirm: async () => {
              isFollowing = false;
              profile.followers_count = Math.max(0, (profile.followers_count || 0) - 1);
              followersValEl.textContent = formatCount(profile.followers_count);
              followBtn.className = 'btn btn-accent';
              followBtn.textContent = 'Follow';

              const { error: err } = await unfollowUser(state.session.user.id, profile.id);
              if (err) {
                isFollowing = true;
                profile.followers_count += 1;
                followersValEl.textContent = formatCount(profile.followers_count);
                followBtn.className = 'btn btn-surface';
                followBtn.textContent = 'Following';
                showToast(err, 'error');
              }
            },
          });
        } else {
          isFollowing = true;
          profile.followers_count = (profile.followers_count || 0) + 1;
          followersValEl.textContent = formatCount(profile.followers_count);
          followBtn.className = 'btn btn-surface';
          followBtn.textContent = 'Following';

          const { error: err } = await followUser(state.session.user.id, profile.id);
          if (err) {
            isFollowing = false;
            profile.followers_count = Math.max(0, profile.followers_count - 1);
            followersValEl.textContent = formatCount(profile.followers_count);
            followBtn.className = 'btn btn-accent';
            followBtn.textContent = 'Follow';
            showToast(err, 'error');
          }
        }
      },
    });

    actionButtons = el('div', { className: 'profile-actions' }, [
      followBtn,
      el('button', { type: 'button', className: 'btn btn-surface', text: 'Message', onClick: () => navigate(`/chat/${profile.username}`) }),
    ]);
  }

  const tabs = [
    { id: 'posts', label: 'Posts' },
    { id: 'photos', label: 'Photos' },
    { id: 'blogs', label: 'Blogs' },
  ];
  if (isMe) tabs.push({ id: 'saved', label: 'Saved' });

  const tabEls = {};
  const tabContent = el('div', { className: 'profile-tab-content' });

  const tabsBar = el('div', { className: 'underline-tabs' }, tabs.map((t) => {
    const btn = el('button', {
      type: 'button',
      className: `underline-tab${t.id === activeTab ? ' active' : ''}`,
      text: t.label,
      onClick: () => switchTab(t.id),
    });
    tabEls[t.id] = btn;
    return btn;
  }));

  async function loadTabContent() {
    tabContent.replaceChildren(el('div', { className: 'skeleton skeleton-card' }));

    const queryOpts = { limit: 40 };
    if (activeTab === 'saved') {
      queryOpts.saved = true;
      queryOpts.feed = 'discover';
    } else {
      queryOpts.author = profile.username;
      if (activeTab === 'photos') queryOpts.kind = 'photo';
      if (activeTab === 'blogs') queryOpts.kind = 'blog';
    }

    const { posts, error } = await fetchFeed(queryOpts);
    if (error) {
      tabContent.replaceChildren(renderEmptyState({ icon: icons.refresh(), title: 'Could not load posts', desc: error }));
      return;
    }

    if (!posts.length) {
      const emptyCopy = {
        posts: isMe ? 'Share your first text, photo, or blog!' : `@${profile.username} hasn’t posted yet.`,
        photos: 'No photos here yet.',
        blogs: 'No blog posts here yet.',
        saved: 'Bookmark posts you love and they’ll show up here.',
      };
      tabContent.replaceChildren(
        renderEmptyState({
          icon: activeTab === 'photos' ? icons.camera() : activeTab === 'saved' ? icons.bookmark(false) : icons.blog(),
          title: 'Nothing here yet',
          desc: emptyCopy[activeTab],
          actionLabel: isMe && activeTab === 'posts' ? 'Create post' : null,
          onAction: isMe && activeTab === 'posts' ? () => openCreatePostSheet((r) => navigate(r)) : null,
        })
      );
      return;
    }

    if (activeTab === 'photos') {
      const grid = el('div', { className: 'photo-grid' });
      posts.forEach((p) => {
        grid.appendChild(
          el('div', { className: 'photo-grid-tile', onClick: () => navigate(`/post/${p.id}`) }, [
            el('img', {
              src: getPostImageUrl(p.image_path),
              alt: p.body ? p.body.slice(0, 80) : `Photo by @${p.username}`,
              loading: 'lazy',
            }),
            el('span', { className: 'photo-tile-badge' }, [icons.heart(true, 12), el('span', { text: formatCount(p.likes_count) })]),
          ])
        );
      });
      tabContent.replaceChildren(grid);
    } else {
      const list = el('div', { className: 'feed-list' });
      posts.forEach((p) => list.appendChild(renderPostCard(p, postHandlers)));
      tabContent.replaceChildren(list);
    }
  }

  function switchTab(next) {
    activeTab = next;
    Object.entries(tabEls).forEach(([id, btn]) => btn.classList.toggle('active', id === next));
    loadTabContent();
  }

  const coverContent = profile.cover_url
    ? el('img', { className: 'profile-cover-img', src: profile.cover_url, alt: `${profile.display_name || profile.username} cover` })
    : null;

  const screen = el('section', {}, [
    el('div', { className: 'profile-cover-wrap' }, [
      coverContent,
      el('button', {
        type: 'button',
        className: 'icon-btn icon-btn-white profile-back-btn',
        'aria-label': 'Go back',
        onClick: () => goBack('/home'),
      }, icons.back()),
    ]),
    el('div', { className: 'profile-avatar-anchor' }, renderAvatar({
      url: profile.avatar_url,
      name: profile.display_name,
      username: profile.username,
      size: 'xl',
      ring: true,
    })),
    el('div', { className: 'profile-identity' }, [
      el('h1', { className: 'profile-name', text: profile.display_name || profile.username }),
      el('div', { className: 'profile-handle', text: `@${profile.username}` }),
      profile.bio ? el('p', { className: 'profile-bio', text: profile.bio }) : null,
    ]),
    el('div', { className: 'profile-stats' }, [
      el('div', { className: 'stat-item' }, [postsValEl, el('span', { className: 'stat-label', text: 'Posts' })]),
      el('button', { type: 'button', className: 'stat-item', onClick: () => openFollowListSheet('followers') }, [
        followersValEl,
        el('span', { className: 'stat-label', text: 'Followers' }),
      ]),
      el('button', { type: 'button', className: 'stat-item', onClick: () => openFollowListSheet('following') }, [
        followingValEl,
        el('span', { className: 'stat-label', text: 'Following' }),
      ]),
    ]),
    actionButtons,
    tabsBar,
    tabContent,
  ]);

  setScreen(screen, { showNav: true, activeTab: isMe ? 'profile' : null });
  await loadTabContent();
}

/* =====================================================================
   SCREEN: POST DETAIL (#/post/:id)
   ===================================================================== */
async function renderPostDetailScreen({ params }) {
  if (!(await ensureAuthenticated())) return;

  const postId = params.id;
  const contentWrap = el('div', { className: 'detail-wrap' }, el('div', { className: 'spinner', style: 'margin:40px auto;' }));
  const headerRight = el('div', { className: 'sub-header-spacer' });

  const commentInput = el('input', {
    type: 'text',
    className: 'input',
    placeholder: 'Add a comment...',
    maxlength: String(MAX_COMMENT_LENGTH),
    'aria-label': 'Add a comment',
  });
  const sendCommentBtn = el('button', {
    type: 'submit',
    className: 'icon-btn',
    style: 'background:var(--accent);color:#fff;',
    'aria-label': 'Send comment',
  }, icons.send());

  const commentForm = el('form', {
    className: 'comment-composer hidden',
    onSubmit: async (e) => {
      e.preventDefault();
      const body = commentInput.value.trim();
      if (!body || !loadedPost) return;
      sendCommentBtn.disabled = true;
      const { comment, error } = await addComment(loadedPost.id, state.session.user.id, body);
      sendCommentBtn.disabled = false;
      if (error) {
        showToast(error, 'error');
        return;
      }
      commentInput.value = '';
      loadedPost.comments_count = (loadedPost.comments_count || 0) + 1;
      if (commentCountEl) commentCountEl.textContent = formatCount(loadedPost.comments_count);
      if (commentsEmptyEl) commentsEmptyEl.remove();
      commentsListEl.appendChild(buildCommentItem(comment));
    },
  }, [commentInput, sendCommentBtn]);

  let loadedPost = null;
  let commentCountEl = null;
  let commentsListEl = null;
  let commentsEmptyEl = null;

  const shell = el('section', { style: 'min-height:100%;' }, [
    el('header', { className: 'sub-header' }, [
      el('button', { type: 'button', className: 'icon-btn', 'aria-label': 'Go back', onClick: () => goBack('/home') }, icons.back()),
      el('h1', { className: 'sub-header-title', text: 'Post' }),
      headerRight,
    ]),
    contentWrap,
  ]);

  const appShell = document.getElementById('app');
  setScreen(shell, { showNav: false, withNavPad: false });
  appShell.appendChild(commentForm);

  const { post, error } = await fetchPostById(postId, state.session.user.id);
  if (!shell.isConnected) {
    commentForm.remove();
    return;
  }
  if (error || !post) {
    contentWrap.replaceChildren(
      renderEmptyState({
        icon: icons.blog(),
        title: 'Post not found',
        desc: error || 'This post may have been deleted.',
        actionLabel: 'Back to Home',
        onAction: () => navigate('/home'),
      })
    );
    return () => { commentForm.remove(); };
  }

  loadedPost = post;
  commentForm.classList.remove('hidden');

  // Three-dot delete menu (only for own post)
  if (post.author_id === state.session.user.id) {
    const popover = el('div', { className: 'menu-popover hidden' }, [
      // FUTURE: edit post
      el('button', {
        type: 'button',
        className: 'menu-item danger',
        onClick: () => {
          popover.classList.add('hidden');
          openConfirmSheet({
            title: 'Delete this post?',
            message: 'This action cannot be undone.',
            confirmLabel: 'Delete',
            danger: true,
            onConfirm: async () => {
              const { error: delErr } = await deletePost(post);
              if (delErr) {
                showToast(delErr, 'error');
                return;
              }
              showToast('Post deleted');
              navigate('/home', { replace: true });
            },
          });
        },
      }, [icons.trash(), el('span', { text: 'Delete post' })]),
    ]);
    const menuBtn = el('button', {
      type: 'button',
      className: 'icon-btn',
      'aria-label': 'Post options',
      onClick: (e) => {
        e.stopPropagation();
        popover.classList.toggle('hidden');
      },
    }, icons.more());
    headerRight.replaceWith(el('div', { className: 'menu-wrap' }, [menuBtn, popover]));
  }

  const handlers = makePostHandlers();

  const authorRow = el('button', {
    type: 'button',
    className: 'post-author-link',
    onClick: () => navigate(`/u/${post.username}`),
  }, [
    renderAvatar({ url: post.avatar_url, name: post.display_name, username: post.username, size: 'md', ring: true }),
    el('div', { style: 'text-align:left;' }, [
      el('div', { className: 'post-author-name', text: post.display_name || post.username }),
      el('div', { className: 'post-author-meta', text: `@${post.username} · ${formatRelativeTime(post.created_at)}` }),
    ]),
  ]);

  const mediaNodes = [];
  if (post.kind === 'photo') {
    mediaNodes.push(el('img', {
      className: 'detail-photo',
      src: getPostImageUrl(post.image_path),
      alt: post.body ? post.body.slice(0, 120) : `Photo by @${post.username}`,
    }));
    if (post.body) mediaNodes.push(el('p', { className: 'detail-caption', text: post.body }));
  } else if (post.kind === 'text') {
    mediaNodes.push(el('p', { className: 'detail-text-body', text: post.body }));
  } else {
    if (post.cover_path) {
      mediaNodes.push(el('img', {
        className: 'detail-blog-cover',
        src: getPostImageUrl(post.cover_path),
        alt: post.title || 'Blog cover',
      }));
    }
    mediaNodes.push(el('div', { className: 'blog-meta-top' }, [
      el('span', { className: 'blog-pill', text: 'BLOG' }),
      el('span', { className: 'blog-read-time', text: `${estimateReadMinutes(post.body)} min read` }),
    ]));
    mediaNodes.push(el('h2', { className: 'detail-blog-title', text: post.title }));
    const mdNode = el('div', { className: 'markdown-body' });
    mdNode.innerHTML = renderSafeMarkdown(post.body);
    mediaNodes.push(mdNode);
  }

  // Action bar
  const likeCountEl = el('span', { text: formatCount(post.likes_count) });
  const likeBtn = el('button', {
    type: 'button',
    className: `action-btn${post.liked_by_me ? ' liked' : ''}`,
    onClick: () => handlers.onLike(post, likeBtn, likeCountEl),
  }, [icons.heart(post.liked_by_me, 21), likeCountEl]);

  commentCountEl = el('span', { text: formatCount(post.comments_count) });
  const commentStatBtn = el('button', {
    type: 'button',
    className: 'action-btn',
    onClick: () => commentInput.focus(),
  }, [icons.comment(20), commentCountEl]);

  const saveBtn = el('button', {
    type: 'button',
    className: `action-btn${post.saved_by_me ? ' saved' : ''}`,
    onClick: () => handlers.onSave(post, saveBtn),
  }, [icons.bookmark(post.saved_by_me, 20)]);

  const shareBtn = el('button', {
    type: 'button',
    className: 'action-btn',
    onClick: () => handlers.onShare(post),
  }, [icons.share(20)]);

  const actionRow = el('div', { className: 'action-row' }, [
    el('div', { className: 'action-group' }, [likeBtn, commentStatBtn]),
    el('div', { className: 'action-group' }, [saveBtn, shareBtn]),
  ]);

  commentsListEl = el('div', { style: 'display:flex;flex-direction:column;gap:12px;' });
  const loadMoreCommentsBtn = el('button', {
    type: 'button',
    className: 'btn btn-surface btn-sm hidden',
    text: 'Load more comments',
  });

  function buildCommentItem(c) {
    const isMine = c.author_id === state.session.user.id;
    const item = el('div', { className: 'comment-item' }, [
      el('button', {
        type: 'button',
        onClick: () => navigate(`/u/${c.author?.username}`),
      }, renderAvatar({
        url: c.author?.avatar_url,
        name: c.author?.display_name,
        username: c.author?.username,
        size: 'sm',
      })),
      el('div', { className: 'comment-bubble' }, [
        el('div', { className: 'comment-head' }, [
          el('div', { style: 'display:flex;align-items:baseline;gap:6px;min-width:0;' }, [
            el('span', { className: 'comment-author', text: c.author?.display_name || c.author?.username || 'User' }),
            el('span', { className: 'comment-time', text: formatRelativeTime(c.created_at) }),
          ]),
          isMine
            ? el('button', {
                type: 'button',
                className: 'comment-delete-btn',
                text: 'Delete',
                onClick: () => {
                  openConfirmSheet({
                    title: 'Delete comment?',
                    confirmLabel: 'Delete',
                    danger: true,
                    onConfirm: async () => {
                      const { error: err } = await deleteComment(c.id);
                      if (err) {
                        showToast(err, 'error');
                        return;
                      }
                      item.remove();
                      loadedPost.comments_count = Math.max(0, (loadedPost.comments_count || 0) - 1);
                      commentCountEl.textContent = formatCount(loadedPost.comments_count);
                    },
                  });
                },
              })
            : null,
        ]),
        el('p', { className: 'comment-body', text: c.body }),
      ]),
    ]);
    return item;
  }

  let commentsOffset = 0;
  async function loadCommentsPage() {
    const { comments, hasMore } = await fetchComments(post.id, commentsOffset);
    commentsOffset += comments.length;
    if (commentsOffset === 0 && !comments.length) {
      commentsEmptyEl = el('p', { className: 'text-muted', style: 'font-size:13.5px;text-align:center;padding:12px 0;', text: 'No comments yet — start the conversation!' });
      commentsListEl.appendChild(commentsEmptyEl);
    }
    comments.forEach((c) => commentsListEl.appendChild(buildCommentItem(c)));
    loadMoreCommentsBtn.classList.toggle('hidden', !hasMore);
  }
  loadMoreCommentsBtn.addEventListener('click', loadCommentsPage);

  contentWrap.replaceChildren(
    authorRow,
    ...mediaNodes,
    actionRow,
    el('div', { className: 'comments-section' }, [
      el('h3', { className: 'section-title', text: 'Comments' }),
      commentsListEl,
      loadMoreCommentsBtn,
    ])
  );

  await loadCommentsPage();
  if (!shell.isConnected) {
    commentForm.remove();
    return;
  }

  const onDocClick = () => {
    const openMenu = shell.querySelector('.menu-popover');
    if (openMenu) openMenu.classList.add('hidden');
  };
  document.addEventListener('click', onDocClick);

  return () => {
    commentForm.remove();
    document.removeEventListener('click', onDocClick);
  };
}

/* =====================================================================
   COMPOSER: TEXT POST (#/new/text)
   ===================================================================== */
async function renderNewTextScreen() {
  if (!(await ensureAuthenticated())) return;

  const textarea = el('textarea', {
    className: 'composer-textarea-lg',
    placeholder: 'What’s orbiting your mind?',
    maxlength: String(MAX_TEXT_LENGTH),
  });
  const counter = el('span', { text: `0/${MAX_TEXT_LENGTH}` });
  const errorEl = el('div', { className: 'text-error hidden' });
  const postBtn = el('button', {
    type: 'button',
    className: 'btn btn-accent btn-sm',
    text: 'Post',
    disabled: true,
  });

  textarea.addEventListener('input', () => {
    const len = textarea.value.length;
    counter.textContent = `${len}/${MAX_TEXT_LENGTH}`;
    counter.classList.toggle('over', len > MAX_TEXT_LENGTH);
    postBtn.disabled = textarea.value.trim().length === 0 || len > MAX_TEXT_LENGTH;
  });

  postBtn.addEventListener('click', async () => {
    errorEl.classList.add('hidden');
    postBtn.disabled = true;
    postBtn.textContent = 'Posting...';

    const { post, error } = await createTextPost(state.session.user.id, textarea.value);
    if (error) {
      postBtn.disabled = false;
      postBtn.textContent = 'Post';
      errorEl.textContent = error;
      errorEl.classList.remove('hidden');
      return;
    }

    showToast('Posted!');
    navigate(`/post/${post.id}`, { replace: true });
  });

  const screen = el('section', {}, [
    el('header', { className: 'sub-header' }, [
      el('button', { type: 'button', className: 'icon-btn', 'aria-label': 'Go back', onClick: () => goBack('/home') }, icons.back()),
      el('h1', { className: 'sub-header-title', text: 'New text post' }),
      postBtn,
    ]),
    el('div', { className: 'composer-body' }, [
      textarea,
      el('div', { className: 'composer-meta-row' }, [
        el('span', { text: 'Plain text · up to 500 characters' }),
        counter,
      ]),
      errorEl,
    ]),
  ]);

  setScreen(screen, { showNav: false, withNavPad: false });
  window.setTimeout(() => textarea.focus(), 50);
}

/* =====================================================================
   COMPOSER: PHOTO POST (#/new/photo)
   ===================================================================== */
async function renderNewPhotoScreen() {
  if (!(await ensureAuthenticated())) return;

  let selectedFile = null;
  let previewUrl = null;

  const fileInput = el('input', {
    type: 'file',
    accept: 'image/*',
    className: 'hidden',
  });
  const errorEl = el('div', { className: 'text-error hidden' });
  const previewContainer = el('div');
  const sizeLabel = el('span', { className: 'text-muted', text: 'Any common photo (JPG, PNG, WebP, etc.) · Max 10 MB' });

  const captionInput = el('textarea', {
    className: 'textarea',
    placeholder: 'Write a caption (optional)...',
    maxlength: String(MAX_CAPTION_LENGTH),
  });
  const captionCounter = el('span', { text: `0/${MAX_CAPTION_LENGTH}` });

  const progressBar = el('div', { className: 'upload-progress-bar' });
  const progressWrap = el('div', { className: 'upload-progress hidden' }, progressBar);

  const postBtn = el('button', {
    type: 'button',
    className: 'btn btn-accent btn-sm',
    text: 'Post',
    disabled: true,
  });

  function clearPreview() {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      previewUrl = null;
    }
    selectedFile = null;
    fileInput.value = '';
    postBtn.disabled = true;
    sizeLabel.textContent = 'Any common photo (JPG, PNG, WebP, etc.) · Max 10 MB';
    renderPicker();
  }

  function renderPicker() {
    if (!selectedFile) {
      previewContainer.replaceChildren(
        el('div', {
          className: 'photo-picker-zone',
          role: 'button',
          tabindex: '0',
          onClick: () => fileInput.click(),
          onKeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') fileInput.click(); },
        }, [
          icons.camera(),
          el('div', { style: 'font-weight:600;', text: 'Tap to choose a photo' }),
          el('div', { style: 'font-size:13px;color:var(--muted);', text: 'Auto-compressed to save space' }),
        ])
      );
    } else {
      previewContainer.replaceChildren(
        el('div', { className: 'photo-preview-wrap' }, [
          el('img', { src: previewUrl, alt: 'Selected photo preview' }),
          el('button', {
            type: 'button',
            className: 'photo-remove-btn',
            'aria-label': 'Remove photo',
            onClick: clearPreview,
          }, icons.close(16)),
        ])
      );
    }
  }

  fileInput.addEventListener('change', async () => {
    errorEl.classList.add('hidden');
    const file = fileInput.files?.[0];
    if (!file) return;

    const validationErr = validateImageFile(file, MAX_IMAGE_BYTES);
    if (validationErr) {
      clearPreview();
      errorEl.textContent = validationErr;
      errorEl.classList.remove('hidden');
      return;
    }

    try {
      const { previewUrl: dataUrl } = await createReliableImagePreview(file);
      selectedFile = file;
      previewUrl = dataUrl;
      sizeLabel.textContent = `Original size: ${formatBytes(file.size)}`;
      postBtn.disabled = false;
      renderPicker();
    } catch {
      clearPreview();
      errorEl.textContent = 'Could not read this photo. Please try another file.';
      errorEl.classList.remove('hidden');
    }
  });

  captionInput.addEventListener('input', () => {
    captionCounter.textContent = `${captionInput.value.length}/${MAX_CAPTION_LENGTH}`;
  });

  postBtn.addEventListener('click', async () => {
    if (!selectedFile) return;
    errorEl.classList.add('hidden');
    postBtn.disabled = true;
    postBtn.textContent = 'Uploading...';
    progressWrap.classList.remove('hidden');
    progressBar.style.width = '10%';

    const { post, error } = await createPhotoPost(
      state.session.user.id,
      selectedFile,
      captionInput.value,
      (pct) => { progressBar.style.width = `${pct}%`; }
    );

    if (error) {
      postBtn.disabled = false;
      postBtn.textContent = 'Post';
      progressWrap.classList.add('hidden');
      errorEl.textContent = error;
      errorEl.classList.remove('hidden');
      return;
    }

    showToast('Posted!');
    navigate(`/post/${post.id}`, { replace: true });
  });

  renderPicker();

  const screen = el('section', {}, [
    el('header', { className: 'sub-header' }, [
      el('button', { type: 'button', className: 'icon-btn', 'aria-label': 'Go back', onClick: () => goBack('/home') }, icons.back()),
      el('h1', { className: 'sub-header-title', text: 'Share a photo' }),
      postBtn,
    ]),
    el('div', { className: 'composer-body' }, [
      fileInput,
      previewContainer,
      el('div', { className: 'composer-meta-row' }, [sizeLabel]),
      errorEl,
      progressWrap,
      el('div', { className: 'field' }, [
        el('label', { className: 'field-label', text: 'Caption' }),
        captionInput,
        el('div', { className: 'composer-meta-row' }, [el('span'), captionCounter]),
      ]),
    ]),
  ]);

  setScreen(screen, { showNav: false, withNavPad: false });
  return () => { if (previewUrl) URL.revokeObjectURL(previewUrl); };
}

/* =====================================================================
   COMPOSER: BLOG POST (#/new/blog)
   ===================================================================== */
async function renderNewBlogScreen() {
  if (!(await ensureAuthenticated())) return;

  let savedDraft = { title: '', body: '' };
  try {
    const raw = localStorage.getItem(BLOG_DRAFT_KEY);
    if (raw) savedDraft = JSON.parse(raw) || savedDraft;
  } catch { /* ignore */ }

  let coverFile = null;
  let coverPreviewUrl = null;
  let isPreview = false;

  const titleInput = el('input', {
    type: 'text',
    className: 'input',
    placeholder: 'Blog title...',
    maxlength: String(MAX_BLOG_TITLE_LENGTH),
    value: savedDraft.title || '',
    style: 'font-size:18px;font-weight:600;',
  });
  const bodyInput = el('textarea', {
    className: 'composer-textarea-lg',
    style: 'min-height:280px;font-size:15.5px;',
    placeholder: 'Write your story in Markdown...\n\n# Heading\n**Bold**, *italic*, > quote, - list',
    maxlength: String(MAX_BLOG_BODY_LENGTH),
  });
  bodyInput.value = savedDraft.body || '';

  const previewBox = el('div', { className: 'blog-preview-box markdown-body hidden' });
  const coverInput = el('input', { type: 'file', accept: 'image/*', className: 'hidden' });
  const coverWrap = el('div');
  const errorEl = el('div', { className: 'text-error hidden' });
  const metaStats = el('span', { className: 'text-muted' });
  const progressBar = el('div', { className: 'upload-progress-bar' });
  const progressWrap = el('div', { className: 'upload-progress hidden' }, progressBar);

  const postBtn = el('button', {
    type: 'button',
    className: 'btn btn-accent btn-sm',
    text: 'Publish',
  });

  function updateDraftAndStats() {
    try {
      localStorage.setItem(BLOG_DRAFT_KEY, JSON.stringify({ title: titleInput.value, body: bodyInput.value }));
    } catch { /* storage full */ }
    const words = bodyInput.value.trim().split(/\s+/).filter(Boolean).length;
    const mins = estimateReadMinutes(bodyInput.value);
    metaStats.textContent = `${words} words · ${mins} min read · Draft saved`;
    postBtn.disabled = !titleInput.value.trim() || !bodyInput.value.trim();
  }

  function insertMd(before, after = '', placeholder = '') {
    if (isPreview) return;
    const start = bodyInput.selectionStart;
    const end = bodyInput.selectionEnd;
    const selected = bodyInput.value.slice(start, end) || placeholder;
    const replacement = `${before}${selected}${after}`;
    bodyInput.setRangeText(replacement, start, end, 'end');
    bodyInput.focus();
    updateDraftAndStats();
  }

  const toolbar = el('div', { className: 'md-toolbar' }, [
    el('button', { type: 'button', className: 'md-tool-btn', title: 'Bold', text: 'B', onClick: () => insertMd('**', '**', 'bold text') }),
    el('button', { type: 'button', className: 'md-tool-btn', title: 'Italic', style: 'font-style:italic;', text: 'I', onClick: () => insertMd('*', '*', 'italic') }),
    el('button', { type: 'button', className: 'md-tool-btn', title: 'Heading', text: 'H2', onClick: () => insertMd('\n## ', '\n', 'Heading') }),
    el('button', { type: 'button', className: 'md-tool-btn', title: 'Bullet list', text: '• List', onClick: () => insertMd('\n- ', '', 'List item') }),
    el('button', { type: 'button', className: 'md-tool-btn', title: 'Quote', text: '“Quote', onClick: () => insertMd('\n> ', '', 'Quote') }),
    el('button', { type: 'button', className: 'md-tool-btn', title: 'Link', text: 'Link', onClick: () => insertMd('[', '](https://example.com)', 'link text') }),
  ]);

  const writeModeBtn = el('button', { type: 'button', className: 'segmented-btn active', text: 'Write', onClick: () => setPreview(false) });
  const previewModeBtn = el('button', { type: 'button', className: 'segmented-btn', text: 'Preview', onClick: () => setPreview(true) });

  function setPreview(next) {
    isPreview = next;
    writeModeBtn.classList.toggle('active', !isPreview);
    previewModeBtn.classList.toggle('active', isPreview);
    bodyInput.classList.toggle('hidden', isPreview);
    toolbar.classList.toggle('hidden', isPreview);
    previewBox.classList.toggle('hidden', !isPreview);
    if (isPreview) {
      previewBox.innerHTML = renderSafeMarkdown(bodyInput.value || '*Nothing to preview yet.*');
    }
  }

  function renderCoverPicker() {
    if (!coverFile) {
      coverWrap.replaceChildren(
        el('button', {
          type: 'button',
          className: 'btn btn-surface btn-sm',
          text: '+ Add optional cover image',
          onClick: () => coverInput.click(),
        })
      );
    } else {
      coverWrap.replaceChildren(
        el('div', { className: 'photo-preview-wrap' }, [
          el('img', { src: coverPreviewUrl, alt: 'Blog cover preview', style: 'max-height:180px;' }),
          el('button', {
            type: 'button',
            className: 'photo-remove-btn',
            'aria-label': 'Remove cover',
            onClick: () => {
              if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl);
              coverFile = null;
              coverPreviewUrl = null;
              coverInput.value = '';
              renderCoverPicker();
            },
          }, icons.close(16)),
        ])
      );
    }
  }

  coverInput.addEventListener('change', async () => {
    errorEl.classList.add('hidden');
    const file = coverInput.files?.[0];
    if (!file) return;
    const err = validateImageFile(file, MAX_IMAGE_BYTES);
    if (err) {
      errorEl.textContent = err;
      errorEl.classList.remove('hidden');
      coverInput.value = '';
      return;
    }
    try {
      const { previewUrl: dataUrl } = await createReliableImagePreview(file);
      coverFile = file;
      coverPreviewUrl = dataUrl;
      renderCoverPicker();
    } catch {
      errorEl.textContent = 'Could not read cover image.';
      errorEl.classList.remove('hidden');
    }
  });

  titleInput.addEventListener('input', updateDraftAndStats);
  bodyInput.addEventListener('input', updateDraftAndStats);

  postBtn.addEventListener('click', async () => {
    errorEl.classList.add('hidden');
    postBtn.disabled = true;
    postBtn.textContent = 'Publishing...';
    progressWrap.classList.remove('hidden');
    progressBar.style.width = '15%';

    const { post, error } = await createBlogPost(
      state.session.user.id,
      { title: titleInput.value, body: bodyInput.value, coverFile },
      (pct) => { progressBar.style.width = `${pct}%`; }
    );

    if (error) {
      postBtn.disabled = false;
      postBtn.textContent = 'Publish';
      progressWrap.classList.add('hidden');
      errorEl.textContent = error;
      errorEl.classList.remove('hidden');
      return;
    }

    try { localStorage.removeItem(BLOG_DRAFT_KEY); } catch { /* ignore */ }
    showToast('Blog published!');
    navigate(`/post/${post.id}`, { replace: true });
  });

  renderCoverPicker();
  updateDraftAndStats();

  const screen = el('section', {}, [
    el('header', { className: 'sub-header' }, [
      el('button', { type: 'button', className: 'icon-btn', 'aria-label': 'Go back', onClick: () => goBack('/home') }, icons.back()),
      el('h1', { className: 'sub-header-title', text: 'Write a blog' }),
      postBtn,
    ]),
    el('div', { className: 'composer-body' }, [
      coverInput,
      coverWrap,
      titleInput,
      el('div', { className: 'segmented segmented-full' }, [writeModeBtn, previewModeBtn]),
      toolbar,
      bodyInput,
      previewBox,
      progressWrap,
      el('div', { className: 'composer-meta-row' }, [metaStats]),
      errorEl,
    ]),
  ]);

  setScreen(screen, { showNav: false, withNavPad: false });
  return () => { if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl); };
}

/* =====================================================================
   SCREEN: EDIT PROFILE (#/edit-profile)
   ===================================================================== */
async function renderEditProfileScreen() {
  if (!(await ensureAuthenticated())) return;

  const p = state.profile;
  let avatarFile = null;
  let coverFile = null;
  let removeAvatar = false;
  let removeCover = false;
  let avatarPreviewUrl = p.avatar_url || null;
  let coverPreviewUrl = p.cover_url || null;
  let avatarBlobUrl = null;
  let coverBlobUrl = null;

  const nameInput = el('input', {
    type: 'text',
    className: 'input',
    value: p.display_name || p.username,
    maxlength: String(MAX_DISPLAY_NAME_LENGTH),
  });
  const bioInput = el('textarea', {
    className: 'textarea',
    placeholder: 'Tell people a little about yourself...',
    maxlength: String(MAX_BIO_LENGTH),
  });
  bioInput.value = p.bio || '';
  const bioCount = el('span', { text: `${bioInput.value.length}/${MAX_BIO_LENGTH}` });
  bioInput.addEventListener('input', () => {
    bioCount.textContent = `${bioInput.value.length}/${MAX_BIO_LENGTH}`;
  });

  const avatarFileInput = el('input', { type: 'file', accept: 'image/*', className: 'hidden' });
  const coverFileInput = el('input', { type: 'file', accept: 'image/*', className: 'hidden' });
  const avatarSlot = el('div');
  const coverSlot = el('div', { className: 'edit-cover-preview' });
  const errorEl = el('div', { className: 'text-error hidden' });
  const saveBtn = el('button', { type: 'button', className: 'btn btn-accent btn-sm', text: 'Save' });

  function renderPreviews() {
    avatarSlot.replaceChildren(
      renderAvatar({ url: avatarPreviewUrl, name: nameInput.value || p.username, username: p.username, size: 'lg', ring: true })
    );
    coverSlot.replaceChildren(
      coverPreviewUrl
        ? el('img', { src: coverPreviewUrl, alt: 'Cover preview' })
        : el('span', { className: 'text-muted', style: 'font-size:13px;', text: 'No cover image' })
    );
  }

  avatarFileInput.addEventListener('change', async () => {
    errorEl.classList.add('hidden');
    const file = avatarFileInput.files?.[0];
    if (!file) return;
    const err = validateImageFile(file, MAX_AVATAR_BYTES);
    if (err) {
      errorEl.textContent = err;
      errorEl.classList.remove('hidden');
      return;
    }
    try {
      const { previewUrl: dataUrl } = await createReliableImagePreview(file);
      avatarFile = file;
      removeAvatar = false;
      avatarPreviewUrl = dataUrl;
      renderPreviews();
    } catch {
      errorEl.textContent = 'Could not read avatar photo.';
      errorEl.classList.remove('hidden');
    }
  });

  coverFileInput.addEventListener('change', async () => {
    errorEl.classList.add('hidden');
    const file = coverFileInput.files?.[0];
    if (!file) return;
    const err = validateImageFile(file, MAX_COVER_BYTES);
    if (err) {
      errorEl.textContent = err;
      errorEl.classList.remove('hidden');
      return;
    }
    try {
      const { previewUrl: dataUrl } = await createReliableImagePreview(file);
      coverFile = file;
      removeCover = false;
      coverPreviewUrl = dataUrl;
      renderPreviews();
    } catch {
      errorEl.textContent = 'Could not read cover photo.';
      errorEl.classList.remove('hidden');
    }
  });

  saveBtn.addEventListener('click', async () => {
    errorEl.classList.add('hidden');
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving...';

    const { profile: updated, error } = await updateOwnProfile({
      userId: state.session.user.id,
      currentProfile: state.profile,
      displayName: nameInput.value,
      bio: bioInput.value,
      avatarFile,
      coverFile,
      removeAvatar,
      removeCover,
    });

    if (error) {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Save';
      errorEl.textContent = error;
      errorEl.classList.remove('hidden');
      return;
    }

    state.profile = updated;
    showToast('Profile saved');
    navigate(`/u/${updated.username}`, { replace: true });
  });

  renderPreviews();

  const screen = el('section', {}, [
    el('header', { className: 'sub-header' }, [
      el('button', { type: 'button', className: 'icon-btn', 'aria-label': 'Go back', onClick: () => goBack(`/u/${p.username}`) }, icons.back()),
      el('h1', { className: 'sub-header-title', text: 'Edit profile' }),
      saveBtn,
    ]),
    el('div', { className: 'composer-body' }, [
      avatarFileInput,
      coverFileInput,
      el('div', { className: 'field' }, [
        el('label', { className: 'field-label', text: 'Cover image' }),
        coverSlot,
        el('div', { style: 'display:flex;gap:8px;margin-top:4px;' }, [
          el('button', { type: 'button', className: 'btn btn-surface btn-sm', text: 'Change cover', onClick: () => coverFileInput.click() }),
          el('button', {
            type: 'button',
            className: 'btn btn-surface btn-sm',
            text: 'Remove',
            onClick: () => {
              coverFile = null;
              coverPreviewUrl = null;
              removeCover = true;
              renderPreviews();
            },
          }),
        ]),
      ]),
      el('div', { className: 'field' }, [
        el('label', { className: 'field-label', text: 'Avatar' }),
        el('div', { className: 'edit-avatar-row' }, [
          avatarSlot,
          el('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;' }, [
            el('button', { type: 'button', className: 'btn btn-surface btn-sm', text: 'Change avatar', onClick: () => avatarFileInput.click() }),
            el('button', {
              type: 'button',
              className: 'btn btn-surface btn-sm',
              text: 'Remove',
              onClick: () => {
                avatarFile = null;
                avatarPreviewUrl = null;
                removeAvatar = true;
                renderPreviews();
              },
            }),
          ]),
        ]),
      ]),
      el('div', { className: 'field' }, [
        el('label', { className: 'field-label', text: 'Display name' }),
        nameInput,
      ]),
      el('div', { className: 'field' }, [
        el('label', { className: 'field-label', text: 'Bio' }),
        bioInput,
        el('div', { className: 'composer-meta-row' }, [el('span'), bioCount]),
      ]),
      el('div', { className: 'field' }, [
        el('label', { className: 'field-label', text: 'Appearance' }),
        el('button', {
          type: 'button',
          className: 'btn btn-surface btn-block',
          onClick: () => openThemePickerSheet(),
        }, [icons.palette(), el('span', { text: 'Change app theme' })]),
      ]),
      errorEl,
    ]),
  ]);

  setScreen(screen, { showNav: false, withNavPad: false });
  return () => {
    if (avatarBlobUrl) URL.revokeObjectURL(avatarBlobUrl);
    if (coverBlobUrl) URL.revokeObjectURL(coverBlobUrl);
  };
}

/* =====================================================================
   COMPOSER: ADD STORY (#/new/story)
   Photo story (any common image <= 10 MB), Video story (<= 30s, <= 25 MB),
   or Text story with gradient backgrounds. Auto-deletes after 24 hours.
   ===================================================================== */
async function renderNewStoryScreen() {
  if (!(await ensureAuthenticated())) return;

  let mode = 'photo'; // 'photo' | 'video' | 'text'
  let selectedFile = null;
  let previewUrl = null;
  let selectedVideoFile = null;
  let videoPreviewUrl = null;
  let videoMime = '';
  let videoDurationSec = 0;
  let bgStyle = STORY_BACKGROUNDS[0].id;

  const photoTabBtn = el('button', {
    type: 'button',
    className: 'segmented-btn active',
    text: 'Photo',
    onClick: () => switchMode('photo'),
  });
  const videoTabBtn = el('button', {
    type: 'button',
    className: 'segmented-btn',
    text: 'Video',
    onClick: () => switchMode('video'),
  });
  const textTabBtn = el('button', {
    type: 'button',
    className: 'segmented-btn',
    text: 'Text',
    onClick: () => switchMode('text'),
  });

  // ---- Photo Story Section ----
  const fileInput = el('input', { type: 'file', accept: 'image/*', className: 'hidden' });
  const photoPreviewBox = el('div');
  const photoSizeLabel = el('span', { className: 'text-muted', text: 'Any common photo · Auto-deletes after 24h' });
  const photoCaptionInput = el('input', {
    type: 'text',
    className: 'input',
    placeholder: 'Add a short caption (optional)...',
    maxlength: String(MAX_STORY_CAPTION_LENGTH),
  });
  const progressBar = el('div', { className: 'upload-progress-bar' });
  const progressWrap = el('div', { className: 'upload-progress hidden' }, progressBar);

  const photoSection = el('div', { style: 'display:flex;flex-direction:column;gap:14px;' }, [
    fileInput,
    photoPreviewBox,
    el('div', { className: 'composer-meta-row' }, [photoSizeLabel]),
    photoCaptionInput,
  ]);

  // ---- Video Story Section (<= 30s) ----
  const videoInput = el('input', { type: 'file', accept: 'video/*', className: 'hidden' });
  const videoPreviewBox = el('div');
  const videoSizeLabel = el('span', { className: 'text-muted', text: `Max ${MAX_STORY_VIDEO_SECONDS}s · Max 25 MB · Auto-deletes after 24h` });
  const videoCaptionInput = el('input', {
    type: 'text',
    className: 'input',
    placeholder: 'Add a short caption (optional)...',
    maxlength: String(MAX_STORY_CAPTION_LENGTH),
  });

  const videoSection = el('div', { className: 'hidden', style: 'display:flex;flex-direction:column;gap:14px;' }, [
    videoInput,
    videoPreviewBox,
    el('div', { className: 'composer-meta-row' }, [videoSizeLabel]),
    videoCaptionInput,
  ]);

  // ---- Text Story Section ----
  const textStoryInput = el('textarea', {
    className: 'story-text-preview-input',
    placeholder: 'Share a moment...',
    maxlength: String(MAX_STORY_CAPTION_LENGTH),
  });
  const textPreviewCard = el('div', {
    className: 'story-text-preview-card',
    style: `background:${STORY_BACKGROUNDS[0].css};`,
  }, textStoryInput);
  const textCounter = el('span', { className: 'text-muted', text: `0/${MAX_STORY_CAPTION_LENGTH}` });

  const swatchesRow = el('div', { className: 'story-bg-swatches' });
  STORY_BACKGROUNDS.forEach((bg, idx) => {
    const sw = el('button', {
      type: 'button',
      className: `story-bg-swatch${idx === 0 ? ' active' : ''}`,
      style: `background:${bg.css};`,
      'aria-label': `Background ${bg.id}`,
      onClick: () => {
        bgStyle = bg.id;
        textPreviewCard.style.background = bg.css;
        swatchesRow.querySelectorAll('.story-bg-swatch').forEach((n) => n.classList.remove('active'));
        sw.classList.add('active');
      },
    });
    swatchesRow.appendChild(sw);
  });

  const textSection = el('div', { className: 'hidden', style: 'display:flex;flex-direction:column;gap:14px;' }, [
    textPreviewCard,
    swatchesRow,
    el('div', { className: 'composer-meta-row' }, [
      el('span', { text: 'Auto-deletes from database after 24 hours' }),
      textCounter,
    ]),
  ]);

  const errorEl = el('div', { className: 'text-error hidden' });
  const shareBtn = el('button', {
    type: 'button',
    className: 'btn btn-accent btn-sm',
    text: 'Share',
    disabled: true,
  });

  function updateShareState() {
    if (mode === 'photo') shareBtn.disabled = !selectedFile;
    else if (mode === 'video') shareBtn.disabled = !selectedVideoFile;
    else shareBtn.disabled = textStoryInput.value.trim().length === 0;
  }

  function switchMode(next) {
    mode = next;
    errorEl.classList.add('hidden');
    photoTabBtn.classList.toggle('active', mode === 'photo');
    videoTabBtn.classList.toggle('active', mode === 'video');
    textTabBtn.classList.toggle('active', mode === 'text');
    photoSection.classList.toggle('hidden', mode !== 'photo');
    videoSection.classList.toggle('hidden', mode !== 'video');
    textSection.classList.toggle('hidden', mode !== 'text');
    updateShareState();
    if (mode === 'text') window.setTimeout(() => textStoryInput.focus(), 40);
  }

  function renderPhotoPicker() {
    if (!selectedFile) {
      photoPreviewBox.replaceChildren(
        el('div', {
          className: 'photo-picker-zone',
          role: 'button',
          tabindex: '0',
          onClick: () => fileInput.click(),
          onKeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') fileInput.click(); },
        }, [
          icons.camera(),
          el('div', { style: 'font-weight:600;', text: 'Tap to choose a photo' }),
          el('div', { style: 'font-size:13px;color:var(--muted);', text: 'JPG, PNG, WebP, GIF, AVIF, BMP, HEIC' }),
        ])
      );
    } else {
      photoPreviewBox.replaceChildren(
        el('div', { className: 'photo-preview-wrap' }, [
          el('img', { src: previewUrl, alt: 'Story preview', style: 'max-height:380px;' }),
          el('button', {
            type: 'button',
            className: 'photo-remove-btn',
            'aria-label': 'Remove photo',
            onClick: () => {
              previewUrl = null;
              selectedFile = null;
              fileInput.value = '';
              photoSizeLabel.textContent = 'Any common photo · Auto-deletes after 24h';
              renderPhotoPicker();
              updateShareState();
            },
          }, icons.close(16)),
        ])
      );
    }
  }

  function renderVideoPicker() {
    if (!selectedVideoFile) {
      videoPreviewBox.replaceChildren(
        el('div', {
          className: 'photo-picker-zone',
          role: 'button',
          tabindex: '0',
          onClick: () => videoInput.click(),
          onKeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') videoInput.click(); },
        }, [
          icons.storyRing(),
          el('div', { style: 'font-weight:600;', text: 'Tap to choose a video' }),
          el('div', { style: 'font-size:13px;color:var(--muted);', text: `Up to ${MAX_STORY_VIDEO_SECONDS} seconds · MP4, WebM, MOV, 3GP` }),
        ])
      );
    } else {
      const videoPreviewEl = el('video', {
        src: videoPreviewUrl,
        controls: true,
        playsinline: true,
        muted: true,
      });
      videoPreviewBox.replaceChildren(
        el('div', { className: 'photo-preview-wrap' }, [
          videoPreviewEl,
          el('span', { className: 'story-duration-badge', text: `0:${String(videoDurationSec).padStart(2, '0')} / 0:${MAX_STORY_VIDEO_SECONDS}` }),
          el('button', {
            type: 'button',
            className: 'photo-remove-btn',
            'aria-label': 'Remove video',
            onClick: () => {
              if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
              videoPreviewUrl = null;
              selectedVideoFile = null;
              videoDurationSec = 0;
              videoInput.value = '';
              videoSizeLabel.textContent = `Max ${MAX_STORY_VIDEO_SECONDS}s · Max 25 MB · Auto-deletes after 24h`;
              renderVideoPicker();
              updateShareState();
            },
          }, icons.close(16)),
        ])
      );
    }
  }

  fileInput.addEventListener('change', async () => {
    errorEl.classList.add('hidden');
    const file = fileInput.files?.[0];
    if (!file) return;
    const err = validateImageFile(file, MAX_IMAGE_BYTES);
    if (err) {
      errorEl.textContent = err;
      errorEl.classList.remove('hidden');
      fileInput.value = '';
      return;
    }
    try {
      const { previewUrl: dataUrl } = await createReliableImagePreview(file);
      selectedFile = file;
      previewUrl = dataUrl;
      photoSizeLabel.textContent = `Original size: ${formatBytes(file.size)}`;
      renderPhotoPicker();
      updateShareState();
    } catch {
      errorEl.textContent = 'Could not read this photo. Please try another file.';
      errorEl.classList.remove('hidden');
    }
  });

  videoInput.addEventListener('change', async () => {
    errorEl.classList.add('hidden');
    const file = videoInput.files?.[0];
    if (!file) return;
    videoSizeLabel.textContent = 'Checking video duration...';
    const res = await validateVideoFile(file, MAX_STORY_VIDEO_BYTES, MAX_STORY_VIDEO_SECONDS);
    if (res.error) {
      videoSizeLabel.textContent = `Max ${MAX_STORY_VIDEO_SECONDS}s · Max 25 MB · Auto-deletes after 24h`;
      errorEl.textContent = res.error;
      errorEl.classList.remove('hidden');
      videoInput.value = '';
      return;
    }
    if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
    selectedVideoFile = file;
    videoMime = res.mime;
    videoDurationSec = res.durationSec;
    videoPreviewUrl = URL.createObjectURL(file);
    videoSizeLabel.textContent = `${videoDurationSec}s · ${formatBytes(file.size)}`;
    renderVideoPicker();
    updateShareState();
  });

  textStoryInput.addEventListener('input', () => {
    textCounter.textContent = `${textStoryInput.value.length}/${MAX_STORY_CAPTION_LENGTH}`;
    updateShareState();
  });

  shareBtn.addEventListener('click', async () => {
    errorEl.classList.add('hidden');
    shareBtn.disabled = true;
    shareBtn.textContent = 'Sharing...';

    let res;
    if (mode === 'photo') {
      progressWrap.classList.remove('hidden');
      progressBar.style.width = '15%';
      res = await createPhotoStory(
        state.session.user.id,
        selectedFile,
        photoCaptionInput.value,
        (pct) => { progressBar.style.width = `${pct}%`; }
      );
    } else if (mode === 'video') {
      progressWrap.classList.remove('hidden');
      progressBar.style.width = '15%';
      res = await createVideoStory(
        state.session.user.id,
        selectedVideoFile,
        videoMime,
        videoDurationSec,
        videoCaptionInput.value,
        (pct) => { progressBar.style.width = `${pct}%`; }
      );
    } else {
      res = await createTextStory(state.session.user.id, textStoryInput.value, bgStyle);
    }

    if (res.error) {
      shareBtn.disabled = false;
      shareBtn.textContent = 'Share';
      progressWrap.classList.add('hidden');
      errorEl.textContent = res.error;
      errorEl.classList.remove('hidden');
      return;
    }

    showToast('Story added! Expires in 24h');
    navigate('/home', { replace: true });
  });

  renderPhotoPicker();
  renderVideoPicker();

  const screen = el('section', {}, [
    el('header', { className: 'sub-header' }, [
      el('button', { type: 'button', className: 'icon-btn', 'aria-label': 'Go back', onClick: () => goBack('/home') }, icons.back()),
      el('h1', { className: 'sub-header-title', text: 'Add story' }),
      shareBtn,
    ]),
    el('div', { className: 'composer-body' }, [
      el('div', { className: 'segmented segmented-full' }, [photoTabBtn, videoTabBtn, textTabBtn]),
      photoSection,
      videoSection,
      textSection,
      progressWrap,
      errorEl,
    ]),
  ]);

  setScreen(screen, { showNav: false, withNavPad: false });
  return () => {
    if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
  };
}

/* =====================================================================
   BOOTSTRAP & ROUTE TABLE
   ===================================================================== */
addRoute('/login', renderLoginScreen);
addRoute('/home', renderHomeScreen);
addRoute('/search', renderSearchScreen);
addRoute('/messages', renderMessagesScreen);
addRoute('/chat/:username', renderChatScreen);
addRoute('/notifications', renderNotificationsScreen);
addRoute('/u/:username', renderProfileScreen);
addRoute('/post/:id', renderPostDetailScreen);
addRoute('/new/story', renderNewStoryScreen);
addRoute('/new/text', renderNewTextScreen);
addRoute('/new/photo', renderNewPhotoScreen);
addRoute('/new/blog', renderNewBlogScreen);
addRoute('/edit-profile', renderEditProfileScreen);

setNotFound(() => {
  navigate(state.session ? '/home' : '/login', { replace: true });
});

async function bootstrap() {
  applyTheme(getActiveTheme());
  const { session } = await getCurrentSession();
  state.session = session;

  if (session?.user?.id) {
    const { profile } = await fetchProfileById(session.user.id);
    state.profile = profile;
    setupNotificationsRealtime();
    if (!window.location.hash || window.location.hash === '#/login') {
      window.location.hash = '#/home';
    }
  } else {
    window.location.hash = '#/login';
  }

  onAuthStateChange((event, nextSession) => {
    state.session = nextSession;
    if (event === 'SIGNED_OUT') {
      teardownRealtime();
      state.profile = null;
      state.unreadCount = 0;
      navigate('/login', { replace: true });
    }
  });

  startRouter();
}

bootstrap();
