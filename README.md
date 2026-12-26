# Orbito

A mobile-first social media web app built with plain HTML, CSS, JavaScript ES modules, and connected to the **Nikola Chat** Supabase project (`feojsmtpebjkqbehylzy`).

## Features (v1)

- **Auth**: Username + password mapped behind the scenes to `<username>@nikola.local` (shared with Nikola Chat: 3–20 lowercase chars `a-z`, `0-9`, `_`, password 6+, confirm password on sign up). No email is ever shown to users.
- **Stories (24h)**: Photo stories & gradient text stories right on the Home row, full-screen story viewer with progress bars, tap left/right navigation, pause on hold, view counts for your own stories, and delete support.
- **6 Switchable Themes**: **Coral** (default), **Mono** (black & white), **Insta** (sunset gradient), **Midnight** (dark mode), **Ocean** (blue & teal), and **Sage** (forest green) — switch anytime from the palette icon on Home or inside Edit Profile (saved in `localStorage`).
- **3 Post Types**:
  - **Text** — up to 500 characters on soft tinted cards
  - **Photo** — 1 image up to 10 MB (accepts all common photo formats: JPG, JPEG, JFIF, PNG, WebP, GIF, AVIF, BMP, HEIC/HEIF, TIFF; auto-resized & EXIF-stripped to WebP/JPEG on client), optional caption up to 500 chars
  - **Blog** — title (1–120 chars) + Markdown body (up to 50,000 chars) with formatting toolbar, live preview, localStorage draft autosave, and optional cover image
  - *No video uploads or players in v1.*
- **Feeds**: `Following` and `Discover` with keyset pagination (`get_feed` RPC), infinite scroll, refresh button, and realtime `"New posts"` pill on Discover.
- **Social**: Follow / Unfollow (one-way, instant), likes (heart pop animation), comments, bookmarks (`Saved` tab on own profile), share (Web Share API / clipboard / native Android share sheet).
- **Profiles**: Cover image, overlapping avatar with ring, bio, `Posts / Followers / Following` counts + list sheets, Edit Profile, 2-column Photos grid.
- **Search**: Debounced people & posts search.
- **Notifications**: Follow, like, and comment notifications with live Realtime bell badge updates.
- **Messages**: Friendly `"Coming soon"` placeholder (private messaging arrives in a future version).

---

## Supabase Setup (Already Connected)

`js/config.js` is already configured with the **Nikola Chat** Supabase project (`feojsmtpebjkqbehylzy`), and all tables (`profiles`, `follows`, `posts`, `likes`, `comments`, `bookmarks`, `notifications`, `stories`, `story_views`) and storage buckets (`avatars` 5 MB, `covers` 5 MB, `post-images` 10 MB, `stories` 10 MB) are already applied and live.

If you ever set up Orbito on a fresh Supabase project:
1. Create a Supabase project and paste its **Project URL** and **anon / publishable public key** (*Settings → API*) into [`js/config.js`](./js/config.js). (**Never** put `service_role` in client code.)
2. Go to **Authentication → Providers → Email**: keep Email **enabled**, and turn **Confirm email OFF**.
3. Open **SQL Editor**, paste [`supabase/schema.sql`](./supabase/schema.sql), and click **RUN**.
4. Confirm in **Storage** that buckets `avatars`, `covers`, `post-images`, and `stories` exist and are public-read.

---

## Run Locally

Because Orbito uses ES modules, serve it from a static HTTP server (do not open `index.html` over `file://`):

```bash
cd orbito
npx serve .
```

Or with Python:

```bash
cd orbito
python -m http.server 3000
```

Then open the printed `http://localhost:...` URL in your browser.

---

## Two-Window Test Script

Once your new Supabase project is configured in `js/config.js`, open two browser windows: **Normal** (User A) and **Incognito/Private** (User B).

1. **Sign up**: Create `alice_test` in Window A and `bob_test` in Window B.
2. **Create all 3 post types (Window A)**:
   - Publish a **Text** post (e.g. `"Hello Orbito!"`).
   - Try uploading an `.mp4` video and an image over **10 MB** → confirm both are rejected cleanly with friendly errors.
   - Publish a valid **Photo** post (JPEG/PNG/WebP ≤ 10 MB) with a caption.
   - Publish a **Blog** post with Markdown (`## Heading`, **bold**, list) and check the **Preview** tab first.
3. **Search, Follow & Engage (Window B)**:
   - Go to **Search**, find `alice_test`, open her profile, and tap **Follow**.
   - Return to **Home → Following** and confirm all 3 of Alice's posts appear.
   - **Like**, **comment**, and **bookmark (save)** a post. Confirm it appears under **Saved** on Bob's own profile.
4. **Live Notifications (Window A)**:
   - Confirm the bell badge updates live without refreshing.
   - Open **Notifications** and confirm follow, like, and comment entries appear, then badge clears.
5. **Unfollow & Delete**:
   - In Window B, **unfollow** `alice_test` (confirm sheet) → confirm Alice's posts disappear from Bob's **Following** feed.
   - In Window A, open the photo post, tap `⋮ → Delete post` → confirm the post is gone and its image file is removed from `storage/post-images`.
6. **Counters Check**:
   - Confirm `posts`, `followers`, `following`, `likes`, and `comments` counts stay accurate across both profiles.
7. **RLS Security Check (Browser DevTools Console in Window B)**:
   ```js
   const { supabase } = await import('./js/supabase.js');
   const res = await supabase.from('profiles').update({ bio: 'hacked' }).eq('username', 'alice_test').select();
   console.log(res); // data should be [] (0 rows updated)
   ```
