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
grant update on table public.messages to authenticated;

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
