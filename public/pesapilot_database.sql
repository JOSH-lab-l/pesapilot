-- PesaPilot Complete PostgreSQL / Supabase Schema
-- Run this migration in your Supabase SQL Editor (https://supabase.com/dashboard).
-- Safe to re-run (idempotent DDL statements).

create extension if not exists "pgcrypto";

-- 1. Users profile table (mirrors auth.users)
create table if not exists public.users (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  phone text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Businesses
create table if not exists public.businesses (
  id text primary key,
  owner_id uuid references auth.users(id) on delete set null default auth.uid(),
  name text not null,
  tagline text not null default 'Your Business. Under Control.',
  category text not null default 'Retail',
  address text not null default '',
  phone text not null default '',
  email text not null default '',
  tax_id text not null default '',
  currency text not null default 'UGX',
  default_low_stock_threshold integer not null default 5,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Business Memberships (RBAC)
create table if not exists public.business_memberships (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'manager', 'cashier')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (business_id, user_id)
);

create index if not exists idx_memberships_user on public.business_memberships (user_id, business_id);

-- 4. Categories (product and expense categories)
create table if not exists public.categories (
  id text primary key,
  business_id text not null references public.businesses(id) on delete cascade,
  name text not null,
  type text not null check (type in ('product', 'expense')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists idx_categories_business on public.categories (business_id, type);

-- 5. Products
create table if not exists public.products (
  id text primary key,
  business_id text not null references public.businesses(id) on delete cascade,
  sku text not null default '',
  name text not null,
  category_id text references public.categories(id) on delete set null,
  category_name text not null default 'General',
  unit text not null default 'pcs',
  purchase_price numeric(14, 2) not null default 0 check (purchase_price >= 0),
  selling_price numeric(14, 2) not null default 0 check (selling_price >= 0),
  stock_quantity numeric(14, 2) not null default 0 check (stock_quantity >= 0),
  low_stock_alert numeric(14, 2) not null default 5 check (low_stock_alert >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create unique index if not exists idx_products_business_sku_unique
  on public.products (business_id, sku)
  where sku <> '' and deleted_at is null;

create index if not exists idx_products_business on public.products (business_id);

-- 6. Sales
create table if not exists public.sales (
  id text primary key,
  business_id text not null references public.businesses(id) on delete cascade,
  receipt_number text not null,
  idempotency_key text not null unique,
  customer_name text not null default 'Walk-in Customer',
  customer_phone text not null default '',
  subtotal numeric(14, 2) not null check (subtotal >= 0),
  discount_type text not null check (discount_type in ('fixed', 'percent')),
  discount_value numeric(14, 2) not null default 0 check (discount_value >= 0),
  discount_amount numeric(14, 2) not null default 0 check (discount_amount >= 0),
  total_amount numeric(14, 2) not null check (total_amount >= 0),
  payment_method text not null check (payment_method in ('cash', 'mobile_money', 'card', 'bank_transfer', 'credit')),
  payment_status text not null check (payment_status in ('paid', 'partial', 'pending')),
  amount_paid numeric(14, 2) not null default 0 check (amount_paid >= 0),
  change_given numeric(14, 2) not null default 0 check (change_given >= 0),
  notes text not null default '',
  cashier_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, receipt_number)
);

create index if not exists idx_sales_business_created on public.sales (business_id, created_at desc);

-- 7. Sale Items
create table if not exists public.sale_items (
  id text primary key,
  sale_id text not null references public.sales(id) on delete cascade,
  business_id text not null references public.businesses(id) on delete cascade,
  product_id text not null references public.products(id) on delete restrict,
  product_name text not null,
  sku text not null default '',
  unit text not null default 'pcs',
  quantity numeric(14, 2) not null check (quantity > 0),
  unit_price numeric(14, 2) not null check (unit_price >= 0),
  unit_cost numeric(14, 2) not null default 0 check (unit_cost >= 0),
  line_total numeric(14, 2) not null check (line_total >= 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_sale_items_sale on public.sale_items (sale_id);

-- 8. Expenses
create table if not exists public.expenses (
  id text primary key,
  business_id text not null references public.businesses(id) on delete cascade,
  title text not null,
  category_id text references public.categories(id) on delete set null,
  category_name text not null default 'Other Expenses',
  amount numeric(14, 2) not null check (amount > 0),
  expense_date date not null,
  payment_method text not null check (payment_method in ('cash', 'mobile_money', 'card', 'bank_transfer', 'credit')),
  vendor text not null default '',
  description text not null default '',
  receipt_ref text not null default '',
  created_by text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists idx_expenses_business_date on public.expenses (business_id, expense_date desc);

-- 9. Inventory Movements
create table if not exists public.inventory_movements (
  id text primary key,
  business_id text not null references public.businesses(id) on delete cascade,
  product_id text not null references public.products(id) on delete cascade,
  product_name text not null,
  type text not null check (type in ('initial', 'restock', 'sale', 'adjustment', 'damage', 'return')),
  quantity_delta numeric(14, 2) not null,
  previous_stock numeric(14, 2) not null,
  new_stock numeric(14, 2) not null,
  unit_cost numeric(14, 2) not null default 0,
  reason text not null default '',
  reference_id text,
  created_by text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_movements_business on public.inventory_movements (business_id, created_at desc);

-- 10. Synchronization Records (Idempotency Ledger)
create table if not exists public.sync_records (
  id uuid primary key default gen_random_uuid(),
  operation_id text not null unique,
  business_id text not null references public.businesses(id) on delete cascade,
  entity_type text not null,
  entity_id text not null,
  action text not null,
  status text not null check (status in ('synced', 'conflict', 'failed')),
  error_message text,
  processed_at timestamptz not null default now()
);

-- Automatically enroll business creator as owner in business_memberships
create or replace function public.handle_new_business_membership()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.owner_id is not null then
    insert into public.business_memberships (business_id, user_id, role, is_active)
    values (new.id, new.owner_id, 'owner', true)
    on conflict (business_id, user_id) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_business_owner_membership on public.businesses;
create trigger trg_business_owner_membership
  after insert on public.businesses
  for each row execute function public.handle_new_business_membership();

-- Helper: verify active membership in a business
create or replace function public.is_business_member(target_business_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.business_memberships bm
    where bm.business_id = target_business_id
      and bm.user_id = auth.uid()
      and bm.is_active = true
  );
$$;

-- Helper: verify owner/manager role for destructive or admin operations
create or replace function public.is_business_admin(target_business_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.business_memberships bm
    where bm.business_id = target_business_id
      and bm.user_id = auth.uid()
      and bm.is_active = true
      and bm.role in ('owner', 'manager')
  );
$$;

-- Enable Row-Level Security on all tables
alter table public.users enable row level security;
alter table public.businesses enable row level security;
alter table public.business_memberships enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.expenses enable row level security;
alter table public.inventory_movements enable row level security;
alter table public.sync_records enable row level security;

-- Drop & recreate RLS policies cleanly so re-running migration succeeds
drop policy if exists "Users can view own profile" on public.users;
drop policy if exists "Users can upsert own profile" on public.users;
create policy "Users can view own profile" on public.users
  for select using (id = auth.uid());
create policy "Users can upsert own profile" on public.users
  for all using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "Members can access business" on public.businesses;
create policy "Members can access business" on public.businesses
  for select using (public.is_business_member(id) or owner_id = auth.uid());
drop policy if exists "Authenticated users can create business" on public.businesses;
create policy "Authenticated users can create business" on public.businesses
  for insert with check (auth.uid() is not null and owner_id = auth.uid());
drop policy if exists "Admins can update business" on public.businesses;
create policy "Admins can update business" on public.businesses
  for update using (public.is_business_admin(id) or owner_id = auth.uid())
  with check (public.is_business_admin(id) or owner_id = auth.uid());

drop policy if exists "Members can read memberships" on public.business_memberships;
create policy "Members can read memberships" on public.business_memberships
  for select using (user_id = auth.uid() or public.is_business_admin(business_id));
drop policy if exists "Owners manage memberships" on public.business_memberships;
create policy "Owners manage memberships" on public.business_memberships
  for all using (public.is_business_admin(business_id))
  with check (public.is_business_admin(business_id));

drop policy if exists "Members manage categories" on public.categories;
create policy "Members manage categories" on public.categories
  for all using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

drop policy if exists "Members manage products" on public.products;
create policy "Members manage products" on public.products
  for all using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

drop policy if exists "Members manage sales" on public.sales;
create policy "Members manage sales" on public.sales
  for all using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

drop policy if exists "Members manage sale_items" on public.sale_items;
create policy "Members manage sale_items" on public.sale_items
  for all using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

drop policy if exists "Members manage expenses" on public.expenses;
create policy "Members manage expenses" on public.expenses
  for all using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

drop policy if exists "Members manage inventory_movements" on public.inventory_movements;
create policy "Members manage inventory_movements" on public.inventory_movements
  for all using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

drop policy if exists "Members manage sync_records" on public.sync_records;
create policy "Members manage sync_records" on public.sync_records
  for all using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

-- Idempotent POS Sale Sync RPC (prevents duplicate sales and validates stock deltas atomically)
create or replace function public.sync_pos_sale(
  p_operation_id text,
  p_sale jsonb,
  p_items jsonb,
  p_movements jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_business_id text := p_sale->>'businessId';
  v_item jsonb;
  v_mov jsonb;
  v_current_stock numeric;
  v_new_stock numeric;
begin
  if not public.is_business_member(v_business_id) then
    raise exception 'Access denied for business %', v_business_id;
  end if;

  -- Idempotency check
  if exists (select 1 from public.sync_records where operation_id = p_operation_id) then
    return jsonb_build_object('status', 'already_synced', 'operation_id', p_operation_id);
  end if;

  -- Insert sale
  insert into public.sales (
    id, business_id, receipt_number, idempotency_key, customer_name, customer_phone,
    subtotal, discount_type, discount_value, discount_amount, total_amount,
    payment_method, payment_status, amount_paid, change_given, notes, cashier_name,
    created_at, updated_at
  ) values (
    p_sale->>'id',
    v_business_id,
    p_sale->>'receiptNumber',
    p_sale->>'idempotencyKey',
    coalesce(p_sale->>'customerName', 'Walk-in Customer'),
    coalesce(p_sale->>'customerPhone', ''),
    (p_sale->>'subtotal')::numeric,
    p_sale->>'discountType',
    (p_sale->>'discountValue')::numeric,
    (p_sale->>'discountAmount')::numeric,
    (p_sale->>'totalAmount')::numeric,
    p_sale->>'paymentMethod',
    p_sale->>'paymentStatus',
    (p_sale->>'amountPaid')::numeric,
    (p_sale->>'changeGiven')::numeric,
    coalesce(p_sale->>'notes', ''),
    coalesce(p_sale->>'cashierName', ''),
    (p_sale->>'createdAt')::timestamptz,
    (p_sale->>'updatedAt')::timestamptz
  ) on conflict (idempotency_key) do nothing;

  -- Insert sale items & deduct stock via delta
  for v_item in select * from jsonb_array_elements(p_items)
  loop
    insert into public.sale_items (
      id, sale_id, business_id, product_id, product_name, sku, unit,
      quantity, unit_price, unit_cost, line_total, created_at
    ) values (
      v_item->>'id',
      v_item->>'saleId',
      v_business_id,
      v_item->>'productId',
      v_item->>'productName',
      coalesce(v_item->>'sku', ''),
      coalesce(v_item->>'unit', 'pcs'),
      (v_item->>'quantity')::numeric,
      (v_item->>'unitPrice')::numeric,
      (v_item->>'unitCost')::numeric,
      (v_item->>'lineTotal')::numeric,
      (v_item->>'createdAt')::timestamptz
    ) on conflict (id) do nothing;

    select stock_quantity into v_current_stock
    from public.products
    where id = v_item->>'productId' and business_id = v_business_id
    for update;

    v_new_stock := coalesce(v_current_stock, 0) - (v_item->>'quantity')::numeric;
    if v_new_stock < 0 then
      raise exception 'Stock conflict on server for product %: available %, requested %',
        v_item->>'productName', coalesce(v_current_stock, 0), (v_item->>'quantity')::numeric;
    end if;

    update public.products
    set stock_quantity = v_new_stock,
        updated_at = now()
    where id = v_item->>'productId' and business_id = v_business_id;
  end loop;

  -- Insert inventory movements
  for v_mov in select * from jsonb_array_elements(p_movements)
  loop
    insert into public.inventory_movements (
      id, business_id, product_id, product_name, type, quantity_delta,
      previous_stock, new_stock, unit_cost, reason, reference_id, created_by, created_at
    ) values (
      v_mov->>'id',
      v_business_id,
      v_mov->>'productId',
      v_mov->>'productName',
      v_mov->>'type',
      (v_mov->>'quantityDelta')::numeric,
      (v_mov->>'previousStock')::numeric,
      (v_mov->>'newStock')::numeric,
      (v_mov->>'unitCost')::numeric,
      coalesce(v_mov->>'reason', ''),
      v_mov->>'referenceId',
      coalesce(v_mov->>'createdBy', ''),
      (v_mov->>'createdAt')::timestamptz
    ) on conflict (id) do nothing;
  end loop;

  insert into public.sync_records (operation_id, business_id, entity_type, entity_id, action, status)
  values (p_operation_id, v_business_id, 'sale', p_sale->>'id', 'record_sale', 'synced');

  return jsonb_build_object('status', 'synced', 'operation_id', p_operation_id);
end;
$$;

-- Idempotent Inventory Stock Adjustment RPC
create or replace function public.sync_inventory_adjustment(
  p_operation_id text,
  p_business_id text,
  p_product_id text,
  p_quantity_delta numeric,
  p_movement jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current_stock numeric;
  v_new_stock numeric;
begin
  if not public.is_business_member(p_business_id) then
    raise exception 'Access denied for business %', p_business_id;
  end if;

  if exists (select 1 from public.sync_records where operation_id = p_operation_id) then
    return jsonb_build_object('status', 'already_synced', 'operation_id', p_operation_id);
  end if;

  select stock_quantity into v_current_stock
  from public.products
  where id = p_product_id and business_id = p_business_id
  for update;

  v_new_stock := coalesce(v_current_stock, 0) + p_quantity_delta;
  if v_new_stock < 0 then
    raise exception 'Server stock adjustment conflict: resulting stock (%) cannot be negative', v_new_stock;
  end if;

  update public.products
  set stock_quantity = v_new_stock,
      updated_at = now()
  where id = p_product_id and business_id = p_business_id;

  insert into public.inventory_movements (
    id, business_id, product_id, product_name, type, quantity_delta,
    previous_stock, new_stock, unit_cost, reason, reference_id, created_by, created_at
  ) values (
    p_movement->>'id',
    p_business_id,
    p_product_id,
    p_movement->>'productName',
    p_movement->>'type',
    p_quantity_delta,
    coalesce(v_current_stock, 0),
    v_new_stock,
    (p_movement->>'unitCost')::numeric,
    coalesce(p_movement->>'reason', ''),
    p_movement->>'referenceId',
    coalesce(p_movement->>'createdBy', ''),
    (p_movement->>'createdAt')::timestamptz
  ) on conflict (id) do nothing;

  insert into public.sync_records (operation_id, business_id, entity_type, entity_id, action, status)
  values (p_operation_id, p_business_id, 'inventory_movement', p_movement->>'id', 'adjust_stock', 'synced');

  return jsonb_build_object('status', 'synced', 'new_stock', v_new_stock);
end;
$$;
