-- Выгрузка RLS схемы public (карточка AUD-15). Только чтение: один SELECT по
-- каталогу Postgres, ничего не создаёт и не меняет.
--
-- ЗАЧЕМ. Политики синхронизируемых таблиц жили только в дашборде Supabase:
-- таблицу без RLS не видели ни тест, ни ревью. Результат этого запроса кладётся
-- в репо как supabase/rls.sql, и test/supabase-rls.test.js сверяет его с
-- маппингом таблиц из js/sync.js.
--
-- КАК ВЫГРУЗИТЬ. Supabase Dashboard → проект Athlete-PRO-V7 → SQL Editor →
-- New query → вставить файл целиком → Run. В результате одна ячейка rls_sql:
-- выделить её, Ctrl+C, вставить содержимое в supabase/rls.sql как есть.
-- Руками в файле ничего не править: тест требует первую строку-метку выгрузки,
-- чтобы в репо не лёг написанный по памяти «ожидаемый» вариант.
--
-- ЧТО В ВЫГРУЗКЕ. По каждой таблице public: enable/disable row level security,
-- force row level security (если включён), и каждая политика из pg_policies
-- в форме create policy — роли, команда, using и with check как их хранит
-- Postgres.

select string_agg(line, E'\n' order by grp, tbl, ord, line) as rls_sql
from (
  select 0 as grp, '' as tbl, 0 as ord,
         '-- AUD-15 выгрузка RLS: ' || current_database() || ', '
           || to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI') || ' UTC' as line

  union all
  select 1, c.relname::text, 0,
         format('alter table public.%I %s row level security;',
                c.relname,
                case when c.relrowsecurity then 'enable' else 'disable' end)
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p')

  union all
  select 1, c.relname::text, 1,
         format('alter table public.%I force row level security;', c.relname)
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relforcerowsecurity

  union all
  select 1, p.tablename::text, 2,
         format('create policy %I on public.%I as %s for %s to %s%s%s;',
                p.policyname,
                p.tablename,
                lower(p.permissive),
                lower(p.cmd),
                array_to_string(p.roles::text[], ', '),
                case when p.qual is not null then E'\n  using (' || p.qual || ')' else '' end,
                case when p.with_check is not null then E'\n  with check (' || p.with_check || ')' else '' end)
  from pg_policies p
  where p.schemaname = 'public'
) s;
