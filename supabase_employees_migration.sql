-- =====================================================================
-- IHM SHOP POS - EMPLOYEES, ATTENDANCE, PAYROLL & PRODUCT VARIANTS MIGRATION
-- Run this script once in Supabase SQL Editor to enable cloud sync for
-- Staff Accounts, Daily Attendance/Leaves, Advances, Salary Slips, and
-- Cover Class/Color columns on Products.
-- =====================================================================

-- 1. Add optional variant_grade & variant_color columns to products
alter table public.products
  add column if not exists variant_grade text default '',
  add column if not exists variant_color text default '';

create index if not exists idx_products_variant_grade on public.products(variant_grade);

-- 2. Employees table (individual staff accounts / profiles per branch)
create table if not exists public.employees (
  id              uuid primary key default gen_random_uuid(),
  shop_id         uuid references public.shops(id) on delete set null,
  employee_code   text not null unique,
  full_name       text not null,
  phone           text,
  cnic            text,
  designation     text not null default 'Salesman',
  monthly_salary  numeric(12,2) not null default 0 check (monthly_salary >= 0),
  joining_date    date not null default current_date,
  status          text not null default 'active' check (status in ('active', 'inactive')),
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index if not exists idx_employees_shop_id on public.employees(shop_id);
create index if not exists idx_employees_status on public.employees(status);

-- 3. Employee Daily Attendance & Leaves table
create table if not exists public.employee_attendance (
  id              uuid primary key default gen_random_uuid(),
  employee_id     uuid not null references public.employees(id) on delete cascade,
  shop_id         uuid references public.shops(id) on delete set null,
  attendance_date date not null,
  status          text not null check (status in ('present', 'absent', 'half_day', 'paid_leave', 'unpaid_leave')),
  check_in        text,
  check_out       text,
  note            text,
  marked_by       uuid references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint unique_employee_attendance_per_day unique (employee_id, attendance_date)
);

create index if not exists idx_emp_attendance_emp_date on public.employee_attendance(employee_id, attendance_date);
create index if not exists idx_emp_attendance_date on public.employee_attendance(attendance_date);
create index if not exists idx_emp_attendance_shop_id on public.employee_attendance(shop_id);

-- 4. Employee Advances, Bonuses & Deductions Ledger
create table if not exists public.employee_adjustments (
  id              uuid primary key default gen_random_uuid(),
  employee_id     uuid not null references public.employees(id) on delete cascade,
  shop_id         uuid references public.shops(id) on delete set null,
  entry_date      date not null default current_date,
  salary_month    text not null, -- Format: YYYY-MM
  type            text not null check (type in ('advance', 'bonus', 'deduction')),
  amount          numeric(12,2) not null check (amount > 0),
  note            text,
  created_by      uuid references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now()
);

create index if not exists idx_emp_adjustments_emp_month on public.employee_adjustments(employee_id, salary_month);

-- 5. Monthly Payroll / Salary Slips Archive
create table if not exists public.employee_payroll (
  id                  uuid primary key default gen_random_uuid(),
  employee_id         uuid not null references public.employees(id) on delete cascade,
  shop_id             uuid references public.shops(id) on delete set null,
  salary_month        text not null, -- Format: YYYY-MM
  base_salary         numeric(12,2) not null default 0,
  present_days        integer not null default 0,
  half_days           integer not null default 0,
  absent_days         integer not null default 0,
  paid_leaves         integer not null default 0,
  unpaid_leaves       integer not null default 0,
  leave_deduction     numeric(12,2) not null default 0,
  total_advances      numeric(12,2) not null default 0,
  total_deductions    numeric(12,2) not null default 0,
  total_bonuses       numeric(12,2) not null default 0,
  net_payable         numeric(12,2) not null default 0,
  payment_status      text not null default 'paid' check (payment_status in ('pending', 'paid')),
  payment_method      text not null default 'cash',
  paid_at             timestamptz,
  note                text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint unique_employee_payroll_month unique (employee_id, salary_month)
);

create index if not exists idx_emp_payroll_month on public.employee_payroll(salary_month);

-- 6. Updated_at triggers (reuses set_updated_at() from advanced_supabase_schema.sql)
drop trigger if exists trg_employees_updated_at on public.employees;
create trigger trg_employees_updated_at before update on public.employees
  for each row execute function set_updated_at();

drop trigger if exists trg_emp_attendance_updated_at on public.employee_attendance;
create trigger trg_emp_attendance_updated_at before update on public.employee_attendance
  for each row execute function set_updated_at();

drop trigger if exists trg_emp_payroll_updated_at on public.employee_payroll;
create trigger trg_emp_payroll_updated_at before update on public.employee_payroll
  for each row execute function set_updated_at();

-- 7. Row Level Security (RLS)
alter table public.employees enable row level security;
alter table public.employee_attendance enable row level security;
alter table public.employee_adjustments enable row level security;
alter table public.employee_payroll enable row level security;

drop policy if exists employees_select on public.employees;
create policy employees_select on public.employees
  for select using ( current_role_is_admin() or shop_id = current_shop_id() );

drop policy if exists employees_admin_write on public.employees;
create policy employees_admin_write on public.employees
  for all using ( current_role_is_admin() ) with check ( current_role_is_admin() );

drop policy if exists emp_attendance_select on public.employee_attendance;
create policy emp_attendance_select on public.employee_attendance
  for select using ( current_role_is_admin() or shop_id = current_shop_id() );

drop policy if exists emp_attendance_write on public.employee_attendance;
create policy emp_attendance_write on public.employee_attendance
  for all using ( current_role_is_admin() or shop_id = current_shop_id() )
  with check ( current_role_is_admin() or shop_id = current_shop_id() );

drop policy if exists emp_adjustments_select on public.employee_adjustments;
create policy emp_adjustments_select on public.employee_adjustments
  for select using ( current_role_is_admin() or shop_id = current_shop_id() );

drop policy if exists emp_adjustments_admin_write on public.employee_adjustments;
create policy emp_adjustments_admin_write on public.employee_adjustments
  for all using ( current_role_is_admin() ) with check ( current_role_is_admin() );

drop policy if exists emp_payroll_select on public.employee_payroll;
create policy emp_payroll_select on public.employee_payroll
  for select using ( current_role_is_admin() or shop_id = current_shop_id() );

drop policy if exists emp_payroll_admin_write on public.employee_payroll;
create policy emp_payroll_admin_write on public.employee_payroll
  for all using ( current_role_is_admin() ) with check ( current_role_is_admin() );
