-- AUD-15 выгрузка RLS: postgres, 2026-12-15 15:17 UTC
alter table public.keepalive_heartbeat enable row level security;
alter table public.nutrition_logs enable row level security;
create policy "Users can manage own nutrition" on public.nutrition_logs as permissive for all to public
  using ((auth.uid() = user_id));
alter table public.profiles enable row level security;
create policy "Users can update own profile" on public.profiles as permissive for update to public
  using ((auth.uid() = id));
create policy "Users can view own profile" on public.profiles as permissive for select to public
  using ((auth.uid() = id));
alter table public.workouts enable row level security;
create policy "Users can manage their own entries" on public.workouts as permissive for all to authenticated
  using ((auth.uid() = user_id))
  with check ((auth.uid() = user_id));
