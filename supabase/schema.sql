-- Run once in the Supabase SQL editor. The app fills in the sample data on first sign-in.
create table pods (id text primary key, name text not null, lead_id text);
create table processes (id text primary key, name text not null, short text not null);
create table shifts (id text primary key, name text not null, start text not null, "end" text not null);
create table employees (
  id text primary key, name text not null, pod_id text not null references pods(id),
  role text not null check (role in ('member','reliever','lead')),
  preferred_off int check (preferred_off between 0 and 6), unavailable_weekdays jsonb not null default '[]',
  skills jsonb not null default '[]', shift_id text references shifts(id) on delete set null, start_date text, end_date text);
create table brands (id text primary key, name text not null, pod_id text not null references pods(id), calendar text not null check (calendar in ('365','NO_PH','NO_SUN_PH')));
create table brand_processes (
  id text primary key, brand_id text not null references brands(id) on delete cascade, process_id text not null references processes(id),
  calendar text check (calendar in ('365','NO_PH','NO_SUN_PH')), min_staff int not null check (min_staff >= 0), weekday_min jsonb not null default '{}',
  window_start text not null, window_end text not null, load int not null check (load between 1 and 100), start_date text, end_date text);
create table coverage_overrides (
  id text primary key, brand_process_id text not null references brand_processes(id) on delete cascade, start_date text not null, end_date text,
  calendar text check (calendar in ('365','NO_PH','NO_SUN_PH')), min_staff int, note text not null default '');
create table assignments (
  id text primary key, employee_id text not null references employees(id) on delete cascade, brand_process_id text not null references brand_processes(id) on delete cascade,
  kind text not null check (kind in ('owner','backup')), start_date text, end_date text);
create table holidays (id text primary key, date text not null, name text not null, brand_id text references brands(id) on delete cascade);
create table leaves (
  id text primary key, employee_id text not null references employees(id) on delete cascade, start_date text not null, end_date text not null,
  status text not null check (status in ('pending','approved','rejected')), reason text not null default '');
create table comp_offs (id text primary key, employee_id text not null references employees(id) on delete cascade, earned_on text not null, expires_on text not null, used_on text);
create table settings (id text primary key, target_run int not null, max_run int not null, max_load int not null, comp_off_days int not null, leads_can_cover boolean not null);
-- One row per roster version. The whole month is stored together so a version is saved or not saved, never half-saved.
create table rosters (
  id text primary key, month text not null, version int not null, status text not null check (status in ('draft','published','archived')),
  note text not null default '', cells jsonb not null, accepted jsonb not null default '[]', created_at text not null, published_at text, rev int not null default 1,
  unique (month, version));
create table audit_log (id text primary key, at text not null, actor text not null, action text not null, detail text not null);

-- The browser never talks to the database. Only the server can, using the service role key.
do $$ declare t text; begin
  foreach t in array array['pods','processes','shifts','employees','brands','brand_processes','coverage_overrides','assignments','holidays','leaves','comp_offs','settings','rosters','audit_log'] loop
    execute format('alter table %I enable row level security', t);
  end loop; end $$;
grant select, insert, update, delete on all tables in schema public to service_role;
