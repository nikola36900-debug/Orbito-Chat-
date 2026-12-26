-- =====================================================================
-- ORBITO (V1) — STANDALONE SUPABASE DATABASE SCHEMA
-- For a brand-new empty Supabase project dedicated exclusively to Orbito.
-- Paste into Supabase Dashboard > SQL Editor and click RUN.
-- =====================================================================

-- 1. PROFILES ---------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  created_at timestamptz not null default now()
);

alter table public.profiles
  add column if not exists display_name text,
  add column if not exists bio text,
  add column if not exists avatar_url text,
  add column if not exists cover_url text,
  add column if not exists posts_count int not null default 0,
  add column if not exists followers_count int not null default 0,
  add column if not exists following_count int not null default 0;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'profiles_bio_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_bio_check
      check (bio is null or char_length(bio) <= 160);
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'profiles_display_name_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_display_name_check
      check (display_name is null or char_length(display_name) between 1 and 40);
  end if;
end $$;

-- Auto-create profile when a new auth user signs up (<username>@orbito.local)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  derived_username text;
begin
  derived_username := lower(split_part(new.email, '@', 1));
  insert into public.profiles (id, username, display_name)
  values (new.id, derived_username, derived_username)
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;

drop policy if exists "profiles readable by signed-in users" on public.profiles;
create policy "profiles readable by signed-in users"
  on public.profiles for select
  to authenticated
  using (true);

drop policy if exists "update own profile" on public.profiles;
create policy "update own profile"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Users may only change these columns (never username or counters)
grant usage on schema public to authenticated;
revoke all on public.profiles from anon;
grant select on public.profiles to authenticated;
revoke insert, update, delete on public.profiles from authenticated, anon;
grant update (display_name, bio, avatar_url, cover_url)
  on public.profiles to authenticated;

-- 2. FOLLOWS ----------------------------------------------------------
create table if not exists public.follows (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  following_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id),
  check (follower_id <> following_id)
);

create index if not exists follows_following_idx
  on public.follows (following_id);

alter table public.follows enable row level security;
revoke all on public.follows from anon;
grant select, insert, delete on public.follows to authenticated;

drop policy if exists "follows readable" on public.follows;
create policy "follows readable"
  on public.follows for select
  to authenticated
  using (true);

drop policy if exists "follow as yourself" on public.follows;
create policy "follow as yourself"
  on public.follows for insert
  to authenticated
  with check (follower_id = (select auth.uid()));

drop policy if exists "unfollow as yourself" on public.follows;
create policy "unfollow as yourself"
  on public.follows for delete
  to authenticated
  using (follower_id = (select auth.uid()));

-- 3. POSTS ------------------------------------------------------------
do $$
begin
  create type public.post_kind as enum ('text', 'photo', 'blog');
exception
  when duplicate_object then null;
end $$;

create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  kind public.post_kind not null,
  title text,
  body text,
  image_path text,   -- photo posts: path inside bucket post-images
  cover_path text,   -- blog posts: optional cover in post-images
  likes_count int not null default 0,
  comments_count int not null default 0,
  created_at timestamptz not null default now(),
  constraint post_shape check (
    (kind = 'text' and title is null and image_path is null
       and cover_path is null
       and char_length(body) between 1 and 500)
    or (kind = 'photo' and title is null and image_path is not null
       and cover_path is null
       and (body is null or char_length(body) <= 500))
    or (kind = 'blog' and image_path is null
       and char_length(title) between 1 and 120
       and char_length(body) between 1 and 50000)
  )
);

create index if not exists posts_author_idx
  on public.posts (author_id, created_at desc);
create index if not exists posts_created_idx
  on public.posts (created_at desc);
create index if not exists posts_kind_created_idx
  on public.posts (kind, created_at desc);

alter table public.posts enable row level security;
revoke all on public.posts from anon;
grant select, insert, delete on public.posts to authenticated;
revoke update on public.posts from anon, authenticated;

drop policy if exists "posts readable" on public.posts;
create policy "posts readable"
  on public.posts for select
  to authenticated
  using (true);

drop policy if exists "create own posts" on public.posts;
create policy "create own posts"
  on public.posts for insert
  to authenticated
  with check (author_id = (select auth.uid()));

drop policy if exists "delete own posts" on public.posts;
create policy "delete own posts"
  on public.posts for delete
  to authenticated
  using (author_id = (select auth.uid()));
-- No UPDATE policy: posts cannot be edited in v1 (counters maintained by triggers).

-- 4. LIKES, COMMENTS, BOOKMARKS --------------------------------------
create table if not exists public.likes (
  user_id uuid not null references public.profiles(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, post_id)
);

create index if not exists likes_post_idx on public.likes (post_id);

alter table public.likes enable row level security;
revoke all on public.likes from anon;
grant select, insert, delete on public.likes to authenticated;

drop policy if exists "see own likes" on public.likes;
create policy "see own likes"
  on public.likes for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "like as yourself" on public.likes;
create policy "like as yourself"
  on public.likes for insert
  to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "unlike as yourself" on public.likes;
create policy "unlike as yourself"
  on public.likes for delete
  to authenticated
  using (user_id = (select auth.uid()));

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 300),
  created_at timestamptz not null default now()
);

create index if not exists comments_post_idx
  on public.comments (post_id, created_at);
create index if not exists comments_author_idx
  on public.comments (author_id);

alter table public.comments enable row level security;
revoke all on public.comments from anon;
grant select, insert, delete on public.comments to authenticated;

drop policy if exists "comments readable" on public.comments;
create policy "comments readable"
  on public.comments for select
  to authenticated
  using (true);

drop policy if exists "comment as yourself" on public.comments;
create policy "comment as yourself"
  on public.comments for insert
  to authenticated
  with check (author_id = (select auth.uid()));

drop policy if exists "delete own comments" on public.comments;
create policy "delete own comments"
  on public.comments for delete
  to authenticated
  using (author_id = (select auth.uid()));

create table if not exists public.bookmarks (
  user_id uuid not null references public.profiles(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, post_id)
);

create index if not exists bookmarks_post_idx on public.bookmarks (post_id);

alter table public.bookmarks enable row level security;
revoke all on public.bookmarks from anon;
grant select, insert, delete on public.bookmarks to authenticated;

drop policy if exists "see own bookmarks" on public.bookmarks;
create policy "see own bookmarks"
  on public.bookmarks for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "save as yourself" on public.bookmarks;
create policy "save as yourself"
  on public.bookmarks for insert
  to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "unsave as yourself" on public.bookmarks;
create policy "unsave as yourself"
  on public.bookmarks for delete
  to authenticated
  using (user_id = (select auth.uid()));

-- 5. NOTIFICATIONS ----------------------------------------------------
create table if not exists public.notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  actor_id uuid not null references public.profiles(id) on delete cascade,
  type text not null check (type in ('follow', 'like', 'comment')),
  post_id uuid references public.posts(id) on delete cascade,
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create index if not exists notifications_user_idx
  on public.notifications (user_id, created_at desc);
create index if not exists notifications_unread_idx
  on public.notifications (user_id)
  where read_at is null;
create index if not exists notifications_actor_idx
  on public.notifications (actor_id);
create index if not exists notifications_post_idx
  on public.notifications (post_id)
  where post_id is not null;

alter table public.notifications enable row level security;
revoke all on public.notifications from anon;
grant select on public.notifications to authenticated;
revoke insert, update, delete on public.notifications
  from authenticated, anon;

drop policy if exists "see own notifications" on public.notifications;
create policy "see own notifications"
  on public.notifications for select
  to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.mark_notifications_read()
returns void
language sql
security definer
set search_path = public
as $$
  update public.notifications
  set read_at = now()
  where (select auth.uid()) is not null
    and user_id = (select auth.uid())
    and read_at is null;
$$;

revoke all on function public.mark_notifications_read() from public, anon;
grant execute on function public.mark_notifications_read() to authenticated;

-- 6. COUNTER + NOTIFICATION TRIGGERS ---------------------------------
create or replace function public.tg_follow_counts()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    update public.profiles set following_count = following_count + 1
      where id = new.follower_id;
    update public.profiles set followers_count = followers_count + 1
      where id = new.following_id;
  else
    update public.profiles set following_count = greatest(following_count - 1, 0)
      where id = old.follower_id;
    update public.profiles set followers_count = greatest(followers_count - 1, 0)
      where id = old.following_id;
  end if;
  return null;
end;
$$;
revoke all on function public.tg_follow_counts() from public, anon, authenticated;

drop trigger if exists follow_counts on public.follows;
create trigger follow_counts
  after insert or delete on public.follows
  for each row execute function public.tg_follow_counts();

create or replace function public.tg_post_counts()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    update public.profiles set posts_count = posts_count + 1
      where id = new.author_id;
  else
    update public.profiles set posts_count = greatest(posts_count - 1, 0)
      where id = old.author_id;
  end if;
  return null;
end;
$$;
revoke all on function public.tg_post_counts() from public, anon, authenticated;

drop trigger if exists post_counts on public.posts;
create trigger post_counts
  after insert or delete on public.posts
  for each row execute function public.tg_post_counts();

create or replace function public.tg_like_counts()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    update public.posts set likes_count = likes_count + 1
      where id = new.post_id;
  else
    update public.posts set likes_count = greatest(likes_count - 1, 0)
      where id = old.post_id;
  end if;
  return null;
end;
$$;
revoke all on function public.tg_like_counts() from public, anon, authenticated;

drop trigger if exists like_counts on public.likes;
create trigger like_counts
  after insert or delete on public.likes
  for each row execute function public.tg_like_counts();

create or replace function public.tg_comment_counts()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    update public.posts set comments_count = comments_count + 1
      where id = new.post_id;
  else
    update public.posts set comments_count = greatest(comments_count - 1, 0)
      where id = old.post_id;
  end if;
  return null;
end;
$$;
revoke all on function public.tg_comment_counts() from public, anon, authenticated;

drop trigger if exists comment_counts on public.comments;
create trigger comment_counts
  after insert or delete on public.comments
  for each row execute function public.tg_comment_counts();

create or replace function public.tg_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_table_name = 'follows' then
    insert into public.notifications (user_id, actor_id, type)
    values (new.following_id, new.follower_id, 'follow');
  elsif tg_table_name = 'likes' then
    insert into public.notifications (user_id, actor_id, type, post_id)
    select p.author_id, new.user_id, 'like', new.post_id
    from public.posts p
    where p.id = new.post_id and p.author_id <> new.user_id;
  elsif tg_table_name = 'comments' then
    insert into public.notifications (user_id, actor_id, type, post_id)
    select p.author_id, new.author_id, 'comment', new.post_id
    from public.posts p
    where p.id = new.post_id and p.author_id <> new.author_id;
  end if;
  return null;
end;
$$;
revoke all on function public.tg_notify() from public, anon, authenticated;

drop trigger if exists notify_follow on public.follows;
create trigger notify_follow
  after insert on public.follows
  for each row execute function public.tg_notify();

drop trigger if exists notify_like on public.likes;
create trigger notify_like
  after insert on public.likes
  for each row execute function public.tg_notify();

drop trigger if exists notify_comment on public.comments;
create trigger notify_comment
  after insert on public.comments
  for each row execute function public.tg_notify();

-- 7. FEED + SUGGESTIONS (RPC) ----------------------------------------
-- One function powers Home (following/discover), profile tabs
-- (author + kind), and Saved. Blog bodies are trimmed to 300 chars;
-- fetch the full post from public.posts on the detail screen.
create or replace function public.get_feed(
  p_feed text default 'discover',      -- 'discover' | 'following'
  p_before timestamptz default null,   -- pagination cursor
  p_limit int default 20,
  p_author text default null,          -- username, for profile tabs
  p_kind text default null,            -- 'text' | 'photo' | 'blog'
  p_saved boolean default false        -- only my bookmarks
)
returns table (
  id uuid,
  author_id uuid,
  username text,
  display_name text,
  avatar_url text,
  kind public.post_kind,
  title text,
  body text,
  image_path text,
  cover_path text,
  likes_count int,
  comments_count int,
  created_at timestamptz,
  liked_by_me boolean,
  saved_by_me boolean
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    p.id,
    p.author_id,
    pr.username,
    pr.display_name,
    pr.avatar_url,
    p.kind,
    p.title,
    case when p.kind = 'blog' then left(p.body, 300) else p.body end,
    p.image_path,
    p.cover_path,
    p.likes_count,
    p.comments_count,
    p.created_at,
    exists (
      select 1 from public.likes l
      where l.post_id = p.id and l.user_id = (select auth.uid())
    ),
    exists (
      select 1 from public.bookmarks b
      where b.post_id = p.id and b.user_id = (select auth.uid())
    )
  from public.posts p
  join public.profiles pr on pr.id = p.author_id
  where p.created_at < coalesce(p_before, 'infinity'::timestamptz)
    and (p_author is null or pr.username = lower(p_author))
    and (p_kind is null or p.kind::text = p_kind)
    and (not p_saved or exists (
      select 1 from public.bookmarks b2
      where b2.post_id = p.id and b2.user_id = (select auth.uid())
    ))
    and (
      p_feed = 'discover'
      or p.author_id = (select auth.uid())
      or exists (
        select 1 from public.follows f
        where f.follower_id = (select auth.uid())
          and f.following_id = p.author_id
      )
    )
  order by p.created_at desc
  limit least(greatest(p_limit, 1), 50);
$$;

create or replace function public.suggest_users(p_limit int default 12)
returns table (
  id uuid,
  username text,
  display_name text,
  avatar_url text,
  followers_count int
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    pr.id,
    pr.username,
    pr.display_name,
    pr.avatar_url,
    pr.followers_count
  from public.profiles pr
  where pr.id <> (select auth.uid())
    and not exists (
      select 1 from public.follows f
      where f.follower_id = (select auth.uid())
        and f.following_id = pr.id
    )
  order by pr.followers_count desc, pr.created_at desc
  limit least(greatest(p_limit, 1), 30);
$$;

revoke all on function public.get_feed(text, timestamptz, int, text, text, boolean) from public, anon;
revoke all on function public.suggest_users(int) from public, anon;
grant execute on function public.get_feed(text, timestamptz, int, text, text, boolean) to authenticated;
grant execute on function public.suggest_users(int) to authenticated;

-- 8. STORAGE (images + 30s video stories) -----------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('avatars', 'avatars', true, 5242880,
    array['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif',
      'image/avif', 'image/bmp', 'image/heic', 'image/heif']),
  ('covers', 'covers', true, 5242880,
    array['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif',
      'image/avif', 'image/bmp', 'image/heic', 'image/heif']),
  ('post-images', 'post-images', true, 10485760,
    array['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif',
      'image/avif', 'image/bmp', 'image/heic', 'image/heif']),
  ('stories', 'stories', true, 26214400,
    array['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif',
      'image/avif', 'image/bmp', 'image/heic', 'image/heif',
      'video/mp4', 'video/webm', 'video/quicktime', 'video/3gpp', 'video/x-matroska'])
on conflict (id) do update set
  file_size_limit = greatest(storage.buckets.file_size_limit, excluded.file_size_limit),
  allowed_mime_types = excluded.allowed_mime_types,
  public = excluded.public;

drop policy if exists "images are public to read" on storage.objects;
create policy "images are public to read"
  on storage.objects for select
  using (bucket_id in ('avatars', 'covers', 'post-images', 'stories'));

drop policy if exists "upload into own folder" on storage.objects;
create policy "upload into own folder"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id in ('avatars', 'covers', 'post-images', 'stories')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "update own files" on storage.objects;
create policy "update own files"
  on storage.objects for update
  to authenticated
  using (
    bucket_id in ('avatars', 'covers', 'post-images', 'stories')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id in ('avatars', 'covers', 'post-images', 'stories')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "delete own files" on storage.objects;
create policy "delete own files"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id in ('avatars', 'covers', 'post-images', 'stories')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- 9. STORIES (24-hour expiring photo, 30s video & text stories) -------
create extension if not exists pg_cron with schema pg_catalog;

do $$
begin
  create type public.story_kind as enum ('photo', 'text', 'video');
exception
  when duplicate_object then null;
end $$;
alter type public.story_kind add value if not exists 'video';

create table if not exists public.stories (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  kind public.story_kind not null,
  image_path text,
  video_path text,
  duration_sec int,
  text_body text,
  bg_style text default 'sunset',
  caption text check (caption is null or char_length(caption) <= 200),
  views_count int not null default 0,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  constraint story_shape check (
    (kind = 'photo' and image_path is not null and video_path is null)
    or (kind = 'video' and video_path is not null and image_path is null
        and (duration_sec is null or duration_sec between 1 and 30))
    or (kind = 'text' and image_path is null and video_path is null
        and char_length(text_body) between 1 and 200)
  )
);

create index if not exists stories_expires_idx
  on public.stories (expires_at desc, created_at asc);
create index if not exists stories_author_idx
  on public.stories (author_id, expires_at desc);

alter table public.stories enable row level security;
revoke all on public.stories from anon;
grant select, insert, delete on public.stories to authenticated;
revoke update on public.stories from anon, authenticated;

drop policy if exists "active stories readable" on public.stories;
create policy "active stories readable"
  on public.stories for select
  to authenticated
  using (expires_at > now() or author_id = (select auth.uid()));

drop policy if exists "create own stories" on public.stories;
create policy "create own stories"
  on public.stories for insert
  to authenticated
  with check (author_id = (select auth.uid()));

drop policy if exists "delete own stories" on public.stories;
create policy "delete own stories"
  on public.stories for delete
  to authenticated
  using (author_id = (select auth.uid()));

create table if not exists public.story_views (
  story_id uuid not null references public.stories(id) on delete cascade,
  viewer_id uuid not null references public.profiles(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (story_id, viewer_id)
);

create index if not exists story_views_viewer_idx
  on public.story_views (viewer_id);

alter table public.story_views enable row level security;
revoke all on public.story_views from anon;
grant select, insert on public.story_views to authenticated;

drop policy if exists "see own story views" on public.story_views;
create policy "see own story views"
  on public.story_views for select
  to authenticated
  using (
    viewer_id = (select auth.uid())
    or exists (
      select 1 from public.stories s
      where s.id = story_id and s.author_id = (select auth.uid())
    )
  );

drop policy if exists "record own story view" on public.story_views;
create policy "record own story view"
  on public.story_views for insert
  to authenticated
  with check (viewer_id = (select auth.uid()));

create or replace function public.tg_story_view_counts()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.stories
  set views_count = views_count + 1
  where id = new.story_id;
  return null;
end;
$$;
revoke all on function public.tg_story_view_counts() from public, anon, authenticated;

drop trigger if exists story_view_counts on public.story_views;
create trigger story_view_counts
  after insert on public.story_views
  for each row execute function public.tg_story_view_counts();

drop function if exists public.get_active_stories();
create or replace function public.get_active_stories()
returns table (
  id uuid,
  author_id uuid,
  username text,
  display_name text,
  avatar_url text,
  kind public.story_kind,
  image_path text,
  video_path text,
  duration_sec int,
  text_body text,
  bg_style text,
  caption text,
  views_count int,
  created_at timestamptz,
  expires_at timestamptz,
  seen_by_me boolean
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    s.id,
    s.author_id,
    pr.username,
    pr.display_name,
    pr.avatar_url,
    s.kind,
    s.image_path,
    s.video_path,
    s.duration_sec,
    s.text_body,
    s.bg_style,
    s.caption,
    s.views_count,
    s.created_at,
    s.expires_at,
    exists (
      select 1 from public.story_views sv
      where sv.story_id = s.id and sv.viewer_id = (select auth.uid())
    )
  from public.stories s
  join public.profiles pr on pr.id = s.author_id
  where s.expires_at > now()
  order by s.created_at asc;
$$;

revoke all on function public.get_active_stories() from public, anon;
grant execute on function public.get_active_stories() to authenticated;

create or replace function public.cleanup_expired_stories()
returns int
language plpgsql
security definer
set search_path = public, storage
as $$
declare
  deleted_count int := 0;
  expired_paths text[];
begin
  with removed as (
    delete from public.stories
    where expires_at <= now()
    returning image_path, video_path
  ),
  paths as (
    select image_path as p from removed where image_path is not null
    union all
    select video_path as p from removed where video_path is not null
  )
  select
    (select count(*) from paths),
    coalesce(array_agg(p), array[]::text[])
  into deleted_count, expired_paths
  from paths;

  if array_length(expired_paths, 1) > 0 then
    delete from storage.objects
    where bucket_id = 'stories'
      and name = any(expired_paths);
  end if;

  return deleted_count;
end;
$$;

revoke all on function public.cleanup_expired_stories() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'orbito-cleanup-expired-stories') then
    perform cron.unschedule('orbito-cleanup-expired-stories');
  end if;
  perform cron.schedule(
    'orbito-cleanup-expired-stories',
    '*/30 * * * *',
    'select public.cleanup_expired_stories();'
  );
end $$;

-- 10. REALTIME (notification badge + new posts pill) -----------------
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'notifications'
  ) then
    alter publication supabase_realtime add table public.notifications;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'posts'
  ) then
    alter publication supabase_realtime add table public.posts;
  end if;
end $$;
