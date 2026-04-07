create extension if not exists pg_trgm;

create table if not exists public.resolver_foods (
  food_id text primary key,
  canonical_name text not null,
  normalized_name text not null,
  food_group_id text,
  edible_part_percent numeric,
  kcal numeric,
  protein numeric,
  fat numeric,
  carbs numeric,
  fiber numeric,
  water numeric,
  salt numeric,
  canonical_tokens text[] not null default '{}',
  descriptor_tokens text[] not null default '{}',
  canonical_search_text text not null default '',
  portions_json jsonb not null default '[]'::jsonb,
  nutrients_json jsonb not null default '{}'::jsonb,
  source_import_id uuid,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.resolver_analysis_runs (
  id uuid primary key default gen_random_uuid(),
  status text not null check (status in ('running', 'completed', 'failed')),
  input_text text,
  images_json jsonb not null default '[]'::jsonb,
  model_name text not null,
  raw_extraction_json jsonb,
  item_count integer not null default 0 check (item_count >= 0),
  error_message text,
  created_at timestamptz not null default timezone('utc', now()),
  completed_at timestamptz,
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.resolver_analysis_items (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.resolver_analysis_runs(id) on delete cascade,
  item_index integer not null,
  item_id text not null,
  day integer not null check (day >= 1),
  meal text not null,
  mention_text text not null,
  lookup_type text not null check (lookup_type in ('food', 'mixed_dish', 'drink')),
  base_food text not null,
  qualifiers text[] not null default '{}',
  preparation text,
  brand text,
  quantity numeric,
  unit text,
  quantity_basis text not null check (quantity_basis in ('direct', 'inferred', 'unknown')),
  ai_confidence numeric,
  needs_confirmation boolean not null default false,
  explicit_components_json jsonb not null default '[]'::jsonb,
  resolution_status text not null check (resolution_status in ('matched', 'review', 'unresolved')),
  selected_food_id text references public.resolver_foods(food_id),
  selected_food_name text,
  resolver_confidence numeric not null default 0,
  review_reasons text[] not null default '{}',
  matching_method text not null default 'none',
  created_at timestamptz not null default timezone('utc', now()),
  unique (run_id, item_index)
);

create table if not exists public.resolver_item_candidates (
  analysis_item_id uuid not null references public.resolver_analysis_items(id) on delete cascade,
  rank integer not null check (rank >= 1),
  food_id text not null references public.resolver_foods(food_id),
  food_name text not null,
  score numeric not null,
  match_features jsonb not null default '{}'::jsonb,
  primary key (analysis_item_id, rank)
);

create index if not exists resolver_foods_group_idx
  on public.resolver_foods (food_group_id);

create index if not exists resolver_foods_normalized_name_trgm_idx
  on public.resolver_foods using gin (normalized_name gin_trgm_ops);

create index if not exists resolver_foods_canonical_search_text_trgm_idx
  on public.resolver_foods using gin (canonical_search_text gin_trgm_ops);

create index if not exists resolver_foods_canonical_tokens_idx
  on public.resolver_foods using gin (canonical_tokens);

create index if not exists resolver_foods_descriptor_tokens_idx
  on public.resolver_foods using gin (descriptor_tokens);

create index if not exists resolver_analysis_runs_status_created_idx
  on public.resolver_analysis_runs (status, created_at desc);

create index if not exists resolver_analysis_items_run_id_idx
  on public.resolver_analysis_items (run_id, item_index);

create index if not exists resolver_analysis_items_selected_food_id_idx
  on public.resolver_analysis_items (selected_food_id);

create index if not exists resolver_analysis_items_resolution_status_idx
  on public.resolver_analysis_items (resolution_status);

drop trigger if exists resolver_foods_set_updated_at on public.resolver_foods;
create trigger resolver_foods_set_updated_at
before update on public.resolver_foods
for each row execute function public.set_updated_at();

drop trigger if exists resolver_analysis_runs_set_updated_at on public.resolver_analysis_runs;
create trigger resolver_analysis_runs_set_updated_at
before update on public.resolver_analysis_runs
for each row execute function public.set_updated_at();

alter table public.resolver_foods enable row level security;
alter table public.resolver_analysis_runs enable row level security;
alter table public.resolver_analysis_items enable row level security;
alter table public.resolver_item_candidates enable row level security;
