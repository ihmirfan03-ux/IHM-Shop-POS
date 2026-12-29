-- =====================================================================
-- IHM SHOP POS - UNLIMITED CATEGORY HIERARCHY & VARIANT METADATA MIGRATION
-- Safe, non-destructive migration: preserves ALL existing categories,
-- products, customers, sales, sale_items, and barcode/IMEI records.
-- =====================================================================

-- 1. Upgrade categories table to support unlimited nesting, images & descriptions
alter table public.categories
  add column if not exists parent_id uuid references public.categories(id) on delete set null,
  add column if not exists description text default '',
  add column if not exists image_url text default '',
  add column if not exists sort_order integer not null default 0,
  add column if not exists updated_at timestamptz not null default now();

-- Allow same subcategory name under different parents (e.g. "Covers" under "iPhone 18 Pro Max" AND under "Samsung S25 Ultra")
alter table public.categories drop constraint if exists categories_name_key;

create unique index if not exists idx_categories_unique_sibling_name
  on public.categories (coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));

create index if not exists idx_categories_parent_id on public.categories(parent_id);

-- 2. Upgrade products table with rich variant columns (preserves all existing rows & model_code/barcode)
alter table public.products
  add column if not exists variant_grade text default '',
  add column if not exists variant_color text default '',
  add column if not exists variant_design text default '',
  add column if not exists variant_model text default '';

create index if not exists idx_products_variant_grade on public.products(variant_grade);
create index if not exists idx_products_variant_color on public.products(variant_color);

-- 3. Optional shop expenses table for accurate Net Profit tracking
create table if not exists public.expenses (
  id          uuid primary key default gen_random_uuid(),
  shop_id     uuid references public.shops(id) on delete set null,
  title       text not null,
  category    text not null default 'General',
  amount      numeric(12,2) not null check (amount > 0),
  expense_date date not null default current_date,
  note        text,
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);

create index if not exists idx_expenses_shop_date on public.expenses(shop_id, expense_date);

alter table public.expenses enable row level security;

drop policy if exists expenses_select on public.expenses;
create policy expenses_select on public.expenses
  for select using ( current_role_is_admin() or shop_id = current_shop_id() );

drop policy if exists expenses_admin_write on public.expenses;
create policy expenses_admin_write on public.expenses
  for all using ( current_role_is_admin() ) with check ( current_role_is_admin() );

-- 4. Keep categories.updated_at fresh
drop trigger if exists trg_categories_updated_at on public.categories;
create trigger trg_categories_updated_at before update on public.categories
  for each row execute function set_updated_at();

-- 5. Enforce RLS on categories (Admin full manage, authenticated users read)
alter table public.categories enable row level security;

drop policy if exists categories_select on public.categories;
create policy categories_select on public.categories
  for select using ( auth.role() = 'authenticated' );

drop policy if exists categories_admin_write on public.categories;
create policy categories_admin_write on public.categories
  for all using ( current_role_is_admin() ) with check ( current_role_is_admin() );
