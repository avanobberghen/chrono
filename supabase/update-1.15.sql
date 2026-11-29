-- =====================================================================
-- Update for version 1.15: riders' gender, display layouts for the result
-- screens, and the orientation of each screen.
--
-- Run once in Supabase > SQL Editor (paste, then Run). Safe to run again.
-- Requires the updates up to 1.12. Nothing is deleted.
-- =====================================================================

-- ---------- Riders: gender ('F', 'M' or '' when not given) ----------
alter table public.riders add column if not exists gender text not null default '';
alter table public.riders drop constraint if exists riders_gender_check;
alter table public.riders add constraint riders_gender_check check (gender in ('', 'F', 'M'));

-- ---------- Display layouts ----------
-- A layout cuts a screen into zones (rows of columns, each with a relative size) and says what
-- each zone shows, e.g. "ranking U15 girls". Made in Admin > Live > Layouts, chosen per screen.
-- grid: { "rows": [ { "h": 1, "cols": [ { "w": 1, "zone": { "type": "ranking", "category": "U15", "gender": "F" } } ] } ] }
create table if not exists public.layouts (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  orientation text not null default 'landscape' check (orientation in ('landscape', 'portrait')),
  kind        text check (kind in ('course', 'circuit', 'trial')),   -- type of session it is made for; null: any
  grid        jsonb not null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid default auth.uid()
);

drop trigger if exists layouts_touch on public.layouts;
create trigger layouts_touch before insert or update on public.layouts
  for each row execute function public.touch_screen();   -- sets updated_at and updated_by (see update-1.12.sql)

-- ---------- Screens: orientation and layout ----------
alter table public.screens add column if not exists orientation text not null default 'landscape';
alter table public.screens drop constraint if exists screens_orientation_check;
alter table public.screens add constraint screens_orientation_check check (orientation in ('landscape', 'portrait'));
alter table public.screens add column if not exists layout_id uuid references public.layouts(id) on delete set null;

-- ---------- Access rules ----------
alter table public.layouts enable row level security;
grant select, insert, update, delete on public.layouts to authenticated;
revoke all on public.layouts from anon;

-- Layouts: every signed-in account reads them (screens need them), only admins make and change them.
drop policy if exists layouts_select on public.layouts;
drop policy if exists layouts_write  on public.layouts;
create policy layouts_select on public.layouts for select to authenticated
  using (public.is_member() or public.is_screen() or public.is_sync());
create policy layouts_write on public.layouts for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------- Realtime ----------
do $$
begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'layouts') then
    alter publication supabase_realtime add table public.layouts;
  end if;
end $$;
