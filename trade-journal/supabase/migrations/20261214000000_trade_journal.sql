-- Trade Journal: um item por linha (cada trade, conta, dia do diário...), sempre de UMA pessoa.
create table if not exists public.tj_items (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind       text not null,
  id         text not null,
  data       jsonb,
  deleted    boolean not null default false,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, kind, id)
);
create index if not exists tj_items_user_updated on public.tj_items (user_id, updated_at);

-- A hora de cada gravação vem do servidor (os aparelhos usam isso para saber o que mudou).
create or replace function public.tj_touch() returns trigger language plpgsql as $$
begin new.updated_at := clock_timestamp(); return new; end $$;
drop trigger if exists tj_items_touch on public.tj_items;
create trigger tj_items_touch before insert or update on public.tj_items for each row execute function public.tj_touch();

-- Cada pessoa só enxerga e altera as próprias linhas.
alter table public.tj_items enable row level security;
drop policy if exists "tj own select" on public.tj_items;
drop policy if exists "tj own insert" on public.tj_items;
drop policy if exists "tj own update" on public.tj_items;
drop policy if exists "tj own delete" on public.tj_items;
create policy "tj own select" on public.tj_items for select to authenticated using (user_id = (select auth.uid()));
create policy "tj own insert" on public.tj_items for insert to authenticated with check (user_id = (select auth.uid()));
create policy "tj own update" on public.tj_items for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "tj own delete" on public.tj_items for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.tj_items from anon;
grant select, insert, update, delete on public.tj_items to authenticated;

-- "Apagar minha conta": apaga a pessoa e (em cascata) todos os dados dela.
create or replace function public.tj_delete_me() returns void language plpgsql security definer set search_path = '' as $$
begin delete from auth.users where id = auth.uid(); end $$;
revoke all on function public.tj_delete_me() from public, anon;
grant execute on function public.tj_delete_me() to authenticated;
