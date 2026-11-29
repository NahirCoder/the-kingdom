-- Kingdom Odyssey message actions
-- Run this once in Supabase SQL Editor before using Copy / Erase actions.

alter table public.messages
  add column if not exists is_erased boolean not null default false;

create table if not exists public.message_hidden_for (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

alter table public.message_hidden_for enable row level security;

grant select, insert, delete on table public.message_hidden_for to authenticated;
revoke update on table public.messages from authenticated;
grant update (content, is_erased) on table public.messages to authenticated;

drop policy if exists "Users can view their own hidden messages" on public.message_hidden_for;
create policy "Users can view their own hidden messages"
on public.message_hidden_for
for select
to authenticated
using (user_id = auth.uid());

drop policy if exists "Hall members can hide messages for themselves" on public.message_hidden_for;
create policy "Hall members can hide messages for themselves"
on public.message_hidden_for
for insert
to authenticated
with check (
  user_id = auth.uid()
  and exists (
    select 1
    from public.messages m
    join public.room_members rm on rm.room_id = m.room_id
    where m.id = message_id
      and rm.user_id = auth.uid()
  )
);

drop policy if exists "Users can unhide their own messages" on public.message_hidden_for;
create policy "Users can unhide their own messages"
on public.message_hidden_for
for delete
to authenticated
using (user_id = auth.uid());

drop policy if exists "Authors can erase their own messages for everyone" on public.messages;
create policy "Authors can erase their own messages for everyone"
on public.messages
for update
to authenticated
using (author_id = auth.uid())
with check (author_id = auth.uid());


-- Only the hall's creator (role = 'king') can permanently surrender it.
create or replace function public.surrender_room(p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not exists (
    select 1
    from public.room_members
    where room_id = p_room_id
      and user_id = auth.uid()
      and role = 'king'
  ) then
    raise exception 'Only the creator of this hall can surrender it.';
  end if;

  delete from public.message_hidden_for
  where message_id in (select id from public.messages where room_id = p_room_id);

  delete from public.messages where room_id = p_room_id;
  delete from public.room_members where room_id = p_room_id;
  delete from public.rooms where id = p_room_id;

  if not found then
    raise exception 'This hall could not be found.';
  end if;
end;
$$;

revoke all on function public.surrender_room(uuid) from public;
grant execute on function public.surrender_room(uuid) to authenticated;

-- Refresh PostgREST's schema cache so the new table and column are visible.
notify pgrst, 'reload schema';
