create extension if not exists "pgcrypto";

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.patients (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  patient_code text not null,
  label text not null,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (owner_user_id, patient_code)
);

create table if not exists public.diet_assessments (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete cascade,
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  input_text text not null default '',
  clinical_notes text,
  latest_run_id uuid,
  summary_snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.diet_assessment_runs (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid references public.diet_assessments(id) on delete set null,
  patient_id uuid references public.patients(id) on delete set null,
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  status text not null check (status in ('running', 'completed', 'failed')),
  input_text text not null default '',
  input_payload jsonb not null default '{}'::jsonb,
  model_name text not null,
  raw_response_text text,
  raw_extraction_json jsonb,
  resolved_rows_json jsonb not null default '[]'::jsonb,
  summary_snapshot jsonb not null default '{}'::jsonb,
  debug_json jsonb not null default '{}'::jsonb,
  item_count integer not null default 0 check (item_count >= 0),
  meal_count integer not null default 0 check (meal_count >= 0),
  entry_count integer not null default 0 check (entry_count >= 0),
  row_count integer not null default 0 check (row_count >= 0),
  normalization_status text not null default 'not_started'
    check (normalization_status in ('not_started', 'normalized', 'failed_extraction', 'failed_normalization', 'completed')),
  extraction_warnings_json text[] not null default '{}',
  normalization_warnings_json text[] not null default '{}',
  error_message text,
  created_at timestamptz not null default timezone('utc', now()),
  completed_at timestamptz,
  updated_at timestamptz not null default timezone('utc', now())
);

alter table public.diet_assessments
  drop constraint if exists diet_assessments_latest_run_id_fkey;

alter table public.diet_assessments
  add constraint diet_assessments_latest_run_id_fkey
  foreign key (latest_run_id) references public.diet_assessment_runs(id) on delete set null;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

drop trigger if exists patients_set_updated_at on public.patients;
create trigger patients_set_updated_at
before update on public.patients
for each row execute function public.set_updated_at();

drop trigger if exists diet_assessments_set_updated_at on public.diet_assessments;
create trigger diet_assessments_set_updated_at
before update on public.diet_assessments
for each row execute function public.set_updated_at();

drop trigger if exists diet_assessment_runs_set_updated_at on public.diet_assessment_runs;
create trigger diet_assessment_runs_set_updated_at
before update on public.diet_assessment_runs
for each row execute function public.set_updated_at();

create index if not exists patients_owner_updated_idx
  on public.patients (owner_user_id, updated_at desc);

create index if not exists diet_assessments_patient_updated_idx
  on public.diet_assessments (patient_id, updated_at desc);

create index if not exists diet_assessment_runs_assessment_created_idx
  on public.diet_assessment_runs (assessment_id, created_at desc);

create index if not exists diet_assessment_runs_patient_created_idx
  on public.diet_assessment_runs (patient_id, created_at desc);

alter table public.profiles enable row level security;
alter table public.patients enable row level security;
alter table public.diet_assessments enable row level security;
alter table public.diet_assessment_runs enable row level security;

drop policy if exists "profiles_own_row" on public.profiles;
create policy "profiles_own_row" on public.profiles
for all
using (auth.uid() = id)
with check (auth.uid() = id);

drop policy if exists "patients_owner_only" on public.patients;
create policy "patients_owner_only" on public.patients
for all
using (auth.uid() = owner_user_id)
with check (auth.uid() = owner_user_id);

drop policy if exists "diet_assessments_owner_only" on public.diet_assessments;
create policy "diet_assessments_owner_only" on public.diet_assessments
for all
using (auth.uid() = owner_user_id)
with check (auth.uid() = owner_user_id);

drop policy if exists "diet_assessment_runs_owner_only" on public.diet_assessment_runs;
create policy "diet_assessment_runs_owner_only" on public.diet_assessment_runs
for all
using (auth.uid() = owner_user_id)
with check (auth.uid() = owner_user_id);
