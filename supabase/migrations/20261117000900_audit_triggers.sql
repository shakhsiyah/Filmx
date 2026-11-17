-- Audit log triggers. Fire after inserts on sensitive tables so every coin
-- movement and unlock leaves a server-side record. Trigger runs as SECURITY
-- DEFINER against audit_logs (which has RLS enabled with no client policies).

create or replace function public.audit_coin_transaction()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.audit_logs (actor_user_id, actor_role, action, target_type, target_id, payload)
  values (
    new.user_id,
    'user',
    'coin.' || new.reason,
    'coin_transaction',
    new.id::text,
    jsonb_build_object('delta', new.delta, 'reference_id', new.reference_id)
  );
  return new;
end;
$$;

drop trigger if exists audit_coin_tx on public.coin_transactions;
create trigger audit_coin_tx after insert on public.coin_transactions
  for each row execute function public.audit_coin_transaction();

create or replace function public.audit_episode_unlock()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.audit_logs (actor_user_id, actor_role, action, target_type, target_id, payload)
  values (
    new.user_id,
    'user',
    'episode.unlock',
    'episode',
    new.episode_id,
    jsonb_build_object(
      'drama_id', new.drama_id,
      'source', new.source,
      'coins_spent', new.coins_spent
    )
  );
  return new;
end;
$$;

drop trigger if exists audit_episode_unlock on public.episode_unlocks;
create trigger audit_episode_unlock after insert on public.episode_unlocks
  for each row execute function public.audit_episode_unlock();

create or replace function public.audit_subscription_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (tg_op = 'INSERT') or (tg_op = 'UPDATE' and old.status is distinct from new.status) then
    insert into public.audit_logs (actor_user_id, actor_role, action, target_type, target_id, payload)
    values (
      new.user_id,
      'system',
      'subscription.' || new.status,
      'subscription',
      new.id::text,
      jsonb_build_object('product_sku', new.product_sku, 'platform', new.platform)
    );
  end if;
  return new;
end;
$$;

drop trigger if exists audit_subscription on public.subscriptions;
create trigger audit_subscription after insert or update on public.subscriptions
  for each row execute function public.audit_subscription_change();
