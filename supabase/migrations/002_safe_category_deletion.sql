-- PesaPilot Safe Category Deletion RPC Migration
-- Revalidates category dependencies atomically on the server before marking a category deleted.
-- Safe to re-run (create or replace function).

create or replace function public.delete_unused_category(
  p_operation_id text,
  p_business_id text,
  p_category_id text,
  p_deleted_at timestamptz default now()
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cat public.categories%rowtype;
  v_product_count integer := 0;
  v_expense_count integer := 0;
  v_remaining_count integer := 0;
begin
  if not public.is_business_member(p_business_id) then
    raise exception 'Access denied for business %', p_business_id;
  end if;

  if exists (select 1 from public.sync_records where operation_id = p_operation_id) then
    return jsonb_build_object('status', 'already_synced', 'operation_id', p_operation_id);
  end if;

  select * into v_cat
  from public.categories
  where id = p_category_id
    and business_id = p_business_id
  for update;

  if not found then
    -- Check if any orphaned records still reference this category id within the business
    select count(*) into v_product_count
    from public.products
    where business_id = p_business_id
      and category_id = p_category_id;

    if v_product_count > 0 then
      raise exception 'Category dependency conflict: % product record(s) still reference this category in the cloud.', v_product_count;
    end if;

    select count(*) into v_expense_count
    from public.expenses
    where business_id = p_business_id
      and category_id = p_category_id;

    if v_expense_count > 0 then
      raise exception 'Category dependency conflict: % expense record(s) still reference this category in the cloud.', v_expense_count;
    end if;

    insert into public.sync_records (operation_id, business_id, entity_type, entity_id, action, status)
    values (p_operation_id, p_business_id, 'category', p_category_id, 'delete', 'synced')
    on conflict (operation_id) do nothing;

    return jsonb_build_object('status', 'not_found_ok', 'operation_id', p_operation_id);
  end if;

  if (v_cat.type = 'product' and lower(trim(v_cat.name)) = 'general merchandise')
     or (v_cat.type = 'expense' and lower(trim(v_cat.name)) = 'other expenses') then
    raise exception 'Category dependency conflict: "%" is a protected default category and cannot be deleted.', v_cat.name;
  end if;

  select count(*) into v_product_count
  from public.products
  where business_id = p_business_id
    and category_id = p_category_id;

  if v_product_count > 0 then
    raise exception 'Category dependency conflict: "%" still has % product record(s) in the cloud.', v_cat.name, v_product_count;
  end if;

  select count(*) into v_expense_count
  from public.expenses
  where business_id = p_business_id
    and category_id = p_category_id;

  if v_expense_count > 0 then
    raise exception 'Category dependency conflict: "%" still has % expense record(s) in the cloud.', v_cat.name, v_expense_count;
  end if;

  select count(*) into v_remaining_count
  from public.categories
  where business_id = p_business_id
    and type = v_cat.type
    and deleted_at is null
    and id <> p_category_id;

  if v_remaining_count = 0 then
    raise exception 'Category dependency conflict: at least one active % category must remain.', v_cat.type;
  end if;

  update public.categories
  set deleted_at = coalesce(v_cat.deleted_at, p_deleted_at),
      updated_at = greatest(updated_at, p_deleted_at)
  where id = p_category_id
    and business_id = p_business_id;

  insert into public.sync_records (operation_id, business_id, entity_type, entity_id, action, status)
  values (p_operation_id, p_business_id, 'category', p_category_id, 'delete', 'synced')
  on conflict (operation_id) do nothing;

  return jsonb_build_object('status', 'deleted', 'operation_id', p_operation_id);
end;
$$;
