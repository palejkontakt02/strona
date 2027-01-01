-- Fitowa / coach — zabezpieczenia (po schema.sql). Uruchom w Supabase: SQL Editor → New query → wklej → Run.
-- Można uruchomić ponownie. Nie zmienia ani nie usuwa istniejących danych.
--
-- Co robi:
--  1. Klient (podopieczny) nie zmienia rozliczenia, daty ani miejsca treningu — także przez API.
--     Jego nowe treningi są zawsze „bez rozliczenia” (nie zużywają pakietu, nie liczą się klubowi).
--  2. Wiersze muszą mieć poprawny kształt, a kolumny id / client_id muszą zgadzać się z danymi.
--  3. Dostęp klienta do danych tylko po POTWIERDZONYM adresie e-mail.
--  4. Klient nie zmienia wizyt w kalendarzu (tylko trener).
--  5. Miejsca i biblioteka ćwiczeń — tylko trener i powiązani klienci, nie każdy zalogowany.
--  6. Trener może być tylko jeden (nikt inny nie przejmie roli).
--  7. Walidacja check-inu samopoczucia.
--  …
--  21. Przypomnienie o samopoczuciu o 8:00 (powiadomienia push).

-- 1. Pola rozliczeniowe treningu chronione przed klientem ---------------------------------------
create or replace function public.guard_client_session() returns trigger
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if is_trainer() then return new; end if;
  if tg_op = 'INSERT' then
    new.data := (new.data - 'clubRate' - 'paymentId') || jsonb_build_object('charge', 'brak');
  else
    -- poprawki klienta: serie, notatki, odczucia tak; rozliczenie, data, miejsce, podopieczny — bez zmian
    foreach k in array array['charge', 'date', 'locationId', 'clubRate', 'paymentId', 'clientId', 'id'] loop
      if old.data ? k then
        new.data := jsonb_set(new.data, array[k], old.data -> k);
      else
        new.data := new.data - k;
      end if;
    end loop;
    new.id := old.id;
    new.client_id := old.client_id;
  end if;
  return new;
end $$;

drop trigger if exists guard_client_session on public.sessions;
create trigger guard_client_session before insert or update on public.sessions
  for each row execute function public.guard_client_session();

-- 2. Kształt danych (NOT VALID: sprawdza nowe zapisy, stare wiersze zostają bez zmian) ------------
alter table public.sessions drop constraint if exists sessions_shape;
alter table public.sessions add constraint sessions_shape check (
  jsonb_typeof(data) = 'object'
  and data ->> 'id' = id
  and data ->> 'clientId' = client_id
  and coalesce(data ->> 'date', '') ~ '^\d{4}-\d{2}-\d{2}$'
  and jsonb_typeof(data -> 'exercises') = 'array'
  and data ->> 'charge' in ('pakiet', 'pojedyncza', 'abonament', 'klub', 'brak')
) not valid;

alter table public.appointments drop constraint if exists appointments_shape;
alter table public.appointments add constraint appointments_shape check (
  jsonb_typeof(data) = 'object'
  and data ->> 'id' = id
  and data ->> 'clientId' = client_id
  and coalesce(data ->> 'date', '') ~ '^\d{4}-\d{2}-\d{2}$'
  and jsonb_typeof(data -> 'time') = 'string'
) not valid;

alter table public.plans drop constraint if exists plans_shape;
alter table public.plans add constraint plans_shape check (
  jsonb_typeof(data) = 'object' and data ->> 'id' = id and data ->> 'clientId' = client_id and jsonb_typeof(data -> 'weeks') = 'array'
) not valid;

alter table public.clients drop constraint if exists clients_shape;
alter table public.clients add constraint clients_shape check (
  jsonb_typeof(data) = 'object' and data ->> 'id' = id and jsonb_typeof(data -> 'name') = 'string'
) not valid;

alter table public.library drop constraint if exists library_shape;
alter table public.library add constraint library_shape check (jsonb_typeof(data) = 'object' and data ->> 'id' = id) not valid;
alter table public.locations drop constraint if exists locations_shape;
alter table public.locations add constraint locations_shape check (jsonb_typeof(data) = 'object' and data ->> 'id' = id) not valid;

-- 3. Klient = potwierdzony e-mail z konta, nie sam tekst w tokenie --------------------------------
create or replace function public.my_client_ids() returns setof text
language sql stable security definer set search_path = public as $$
  select c.id from clients c
  join auth.users u on u.id = auth.uid()
  where u.email_confirmed_at is not null
    and c.email is not null
    and lower(c.email) = lower(u.email);
$$;

-- 4. Wizyty zmienia tylko trener ------------------------------------------------------------------
drop policy if exists client_update on public.appointments;

-- 5. Miejsca i biblioteka: trener (reguła trainer_all) albo powiązany klient ----------------------
drop policy if exists client_read on public.library;
create policy client_read on public.library for select to authenticated
  using (exists (select 1 from public.my_client_ids()));
drop policy if exists client_read on public.locations;
create policy client_read on public.locations for select to authenticated
  using (exists (select 1 from public.my_client_ids()));

-- 6. Jeden trener --------------------------------------------------------------------------------
create unique index if not exists trainers_single on public.trainers ((true));

create or replace function public.claim_trainer() returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return false; end if;
  lock table trainers in exclusive mode;
  if exists (select 1 from trainers) then
    return exists (select 1 from trainers where user_id = auth.uid());
  end if;
  insert into trainers (user_id) values (auth.uid());
  return true;
end $$;

-- 7. Check-in: tylko data + oceny 1–5 -------------------------------------------------------------
create or replace function public.save_checkin(p_client_id text, p_checkin jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  k text;
  clean jsonb;
begin
  perform set_config('fitowa.rpc', '1', true); -- zapis przez funkcję podopiecznego (patrz guard_client_owned)
  if not (is_trainer() or p_client_id in (select my_client_ids())) then
    raise exception 'Brak dostępu';
  end if;
  if jsonb_typeof(p_checkin) is distinct from 'object' or coalesce(p_checkin ->> 'date', '') !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'Nieprawidłowy check-in';
  end if;
  clean := jsonb_build_object('date', p_checkin ->> 'date');
  foreach k in array array['sleep', 'energy', 'muscle', 'stress', 'mood'] loop
    if jsonb_typeof(p_checkin -> k) = 'number' and (p_checkin ->> k)::numeric between 1 and 5 then
      clean := clean || jsonb_build_object(k, (p_checkin ->> k)::numeric);
    end if;
  end loop;
  update clients
  set data = jsonb_set(
        data, '{checkins}',
        coalesce((select jsonb_agg(c) from jsonb_array_elements(coalesce(data -> 'checkins', '[]'::jsonb)) c
                  where (c ->> 'date') is distinct from (clean ->> 'date')), '[]'::jsonb) || jsonb_build_array(clean)),
      updated_at = now()
  where id = p_client_id;
end $$;

revoke all on function public.guard_client_session, public.my_client_ids, public.claim_trainer, public.save_checkin from public, anon;
grant execute on function public.my_client_ids, public.claim_trainer, public.save_checkin to authenticated;
notify pgrst, 'reload schema';

-- 8. Podopieczny może oznaczyć jako niewykonany (usunąć) tylko swój trening bez rozliczenia
drop policy if exists client_delete on public.sessions;
create policy client_delete on public.sessions for delete to authenticated
  using (client_id in (select public.my_client_ids()) and data ->> 'charge' = 'brak');

-- 9. Trener widzi konta w aplikacji (e-mail, potwierdzenie, ostatnie logowanie) — tylko trener
create or replace function public.trainer_accounts()
returns table (email text, confirmed boolean, created_at timestamptz, last_sign_in_at timestamptz, is_trainer boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_trainer() then raise exception 'Brak dostępu'; end if;
  return query
    select lower(u.email)::text, u.email_confirmed_at is not null, u.created_at, u.last_sign_in_at,
           exists (select 1 from trainers t where t.user_id = u.id)
    from auth.users u
    order by u.created_at desc;
end $$;
revoke all on function public.trainer_accounts from public, anon;
grant execute on function public.trainer_accounts to authenticated;
notify pgrst, 'reload schema';

-- 10. Zadania dzienne (odhaczenia) i notatki od podopiecznego — zapis tylko przez te funkcje
create or replace function public.save_habit_day(p_client_id text, p_date text, p_done jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare clean jsonb;
begin
  perform set_config('fitowa.rpc', '1', true); -- zapis przez funkcję podopiecznego (patrz guard_client_owned)
  if not (is_trainer() or p_client_id in (select my_client_ids())) then raise exception 'Brak dostępu'; end if;
  if coalesce(p_date, '') !~ '^\d{4}-\d{2}-\d{2}$' or jsonb_typeof(p_done) is distinct from 'array' or jsonb_array_length(p_done) > 50 then
    raise exception 'Nieprawidłowe dane';
  end if;
  select coalesce(jsonb_agg(x), '[]'::jsonb) into clean from jsonb_array_elements(p_done) x where jsonb_typeof(x) = 'string' and length(x #>> '{}') <= 64;
  update clients
  set data = jsonb_set(data, '{habitLog}',
        coalesce((select jsonb_agg(d order by d ->> 'date') from (
          select d from jsonb_array_elements(coalesce(data -> 'habitLog', '[]'::jsonb)) d where d ->> 'date' is distinct from p_date
          order by d ->> 'date' desc limit 399) t), '[]'::jsonb)
        || jsonb_build_array(jsonb_build_object('date', p_date, 'done', clean))),
      updated_at = now()
  where id = p_client_id;
end $$;

create or replace function public.add_client_note(p_client_id text, p_note jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare txt text := left(coalesce(p_note ->> 'text', ''), 2000);
begin
  perform set_config('fitowa.rpc', '1', true); -- zapis przez funkcję podopiecznego (patrz guard_client_owned)
  if not (is_trainer() or p_client_id in (select my_client_ids())) then raise exception 'Brak dostępu'; end if;
  if length(trim(txt)) = 0 then raise exception 'Pusta notatka'; end if;
  update clients
  set data = jsonb_set(data, '{inbox}',
        coalesce((select jsonb_agg(n) from (select n from jsonb_array_elements(coalesce(data -> 'inbox', '[]'::jsonb)) n offset greatest(0, jsonb_array_length(coalesce(data -> 'inbox', '[]'::jsonb)) - 199)) t), '[]'::jsonb)
        || jsonb_build_array(jsonb_build_object('id', left(coalesce(p_note ->> 'id', md5(random()::text)), 40), 'at', now(), 'text', txt))),
      updated_at = now()
  where id = p_client_id;
end $$;

revoke all on function public.save_habit_day, public.add_client_note from public, anon;
grant execute on function public.save_habit_day, public.add_client_note to authenticated;
notify pgrst, 'reload schema';

-- 11. Zapis profilu przez trenera nie nadpisuje danych zapisywanych przez podopiecznego
--     (odhaczenia zadań, check-iny, wiadomości) — trener może tylko oznaczać wiadomości jako przeczytane.
create or replace function public.guard_client_owned() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('fitowa.rpc', true), '') = '1' then return new; end if;
  new.data := new.data || jsonb_build_object(
    'habitLog', coalesce(old.data -> 'habitLog', '[]'::jsonb),
    'checkins', coalesce(old.data -> 'checkins', '[]'::jsonb),
    'inbox', coalesce((
      select jsonb_agg(o || case when exists (
          select 1 from jsonb_array_elements(coalesce(new.data -> 'inbox', '[]'::jsonb)) n
          where n ->> 'id' = o ->> 'id' and (n ->> 'read')::boolean is true) then '{"read": true}'::jsonb else '{}'::jsonb end)
      from jsonb_array_elements(coalesce(old.data -> 'inbox', '[]'::jsonb)) o), '[]'::jsonb));
  return new;
end $$;

drop trigger if exists guard_client_owned on public.clients;
create trigger guard_client_owned before update on public.clients
  for each row execute function public.guard_client_owned();
notify pgrst, 'reload schema';

-- 12. Nagrania serii (wideo techniki) — prywatny koszyk Storage „set-videos”.
--     Folder = id podopiecznego; trener widzi i usuwa wszystko, podopieczny tylko swój folder.
--     Limit 50 MB na plik (darmowy plan; w płatnym można podnieść file_size_limit).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('set-videos', 'set-videos', false, 52428800, array['video/*'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists set_videos_trainer on storage.objects;
create policy set_videos_trainer on storage.objects for all to authenticated
  using (bucket_id = 'set-videos' and public.is_trainer())
  with check (bucket_id = 'set-videos' and public.is_trainer());

drop policy if exists set_videos_client_read on storage.objects;
create policy set_videos_client_read on storage.objects for select to authenticated
  using (bucket_id = 'set-videos' and (storage.foldername(name))[1] in (select public.my_client_ids()));

drop policy if exists set_videos_client_insert on storage.objects;
create policy set_videos_client_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'set-videos' and (storage.foldername(name))[1] in (select public.my_client_ids()));

drop policy if exists set_videos_client_delete on storage.objects;
create policy set_videos_client_delete on storage.objects for delete to authenticated
  using (bucket_id = 'set-videos' and (storage.foldername(name))[1] in (select public.my_client_ids()));

-- 13. Przegląd treningów przez trenera i wiadomości powiązane z treningiem.
--     Podopieczny nie ustawia ani nie zmienia „obejrzane” (reviewedAt) i komentarza trenera (coachNote);
--     notatka z podsumowania treningu trafia do wiadomości z odnośnikiem do treningu (sessionId).
create or replace function public.guard_client_session() returns trigger
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if is_trainer() then return new; end if;
  if tg_op = 'INSERT' then
    new.data := (new.data - 'clubRate' - 'paymentId' - 'reviewedAt' - 'coachNote') || jsonb_build_object('charge', 'brak');
  else
    -- poprawki klienta: serie, notatki, odczucia tak; rozliczenie, data, miejsce, podopieczny, ocena trenera — bez zmian
    foreach k in array array['charge', 'date', 'locationId', 'clubRate', 'paymentId', 'clientId', 'id', 'reviewedAt', 'coachNote'] loop
      if old.data ? k then
        new.data := jsonb_set(new.data, array[k], old.data -> k);
      else
        new.data := new.data - k;
      end if;
    end loop;
    new.id := old.id;
    new.client_id := old.client_id;
  end if;
  return new;
end $$;

create or replace function public.add_client_note(p_client_id text, p_note jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare txt text := left(coalesce(p_note ->> 'text', ''), 2000);
begin
  perform set_config('fitowa.rpc', '1', true); -- zapis przez funkcję podopiecznego (patrz guard_client_owned)
  if not (is_trainer() or p_client_id in (select my_client_ids())) then raise exception 'Brak dostępu'; end if;
  if length(trim(txt)) = 0 then raise exception 'Pusta notatka'; end if;
  update clients
  set data = jsonb_set(data, '{inbox}',
        coalesce((select jsonb_agg(n) from (select n from jsonb_array_elements(coalesce(data -> 'inbox', '[]'::jsonb)) n offset greatest(0, jsonb_array_length(coalesce(data -> 'inbox', '[]'::jsonb)) - 199)) t), '[]'::jsonb)
        || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
             'id', left(coalesce(p_note ->> 'id', md5(random()::text)), 40), 'at', now(), 'text', txt,
             'sessionId', left(p_note ->> 'sessionId', 40))))),
      updated_at = now()
  where id = p_client_id;
end $$;
notify pgrst, 'reload schema';

-- 14. Trener może ukryć wiadomość podopiecznego (np. wysłaną przez pomyłkę) — oprócz „przeczytane”
--     przenoszona jest flaga „hidden”; treści wiadomości trener nadal nie zmieni ani nie podmieni.
create or replace function public.guard_client_owned() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('fitowa.rpc', true), '') = '1' then return new; end if;
  new.data := new.data || jsonb_build_object(
    'habitLog', coalesce(old.data -> 'habitLog', '[]'::jsonb),
    'checkins', coalesce(old.data -> 'checkins', '[]'::jsonb),
    'inbox', coalesce((
      select jsonb_agg(o
        || case when exists (select 1 from jsonb_array_elements(coalesce(new.data -> 'inbox', '[]'::jsonb)) n
                             where n ->> 'id' = o ->> 'id' and (n ->> 'read')::boolean is true) then '{"read": true}'::jsonb else '{}'::jsonb end
        || case when exists (select 1 from jsonb_array_elements(coalesce(new.data -> 'inbox', '[]'::jsonb)) n
                             where n ->> 'id' = o ->> 'id' and (n ->> 'hidden')::boolean is true) then '{"hidden": true}'::jsonb else '{}'::jsonb end)
      from jsonb_array_elements(coalesce(old.data -> 'inbox', '[]'::jsonb)) o), '[]'::jsonb));
  return new;
end $$;
notify pgrst, 'reload schema';

-- 15. Dane tylko dla trenera: wywiad zdrowotny (PAR-Q, leki, zgoda lekarza, przeciwwskazania),
--     prywatne notatki i notatki z wizyt. Osobna tabela — podopieczny nie ma do niej żadnego dostępu.
create table if not exists public.trainer_notes (
  id text primary key,
  client_id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.trainer_notes enable row level security;
drop policy if exists trainer_all on public.trainer_notes;
create policy trainer_all on public.trainer_notes for all to authenticated
  using (public.is_trainer()) with check (public.is_trainer());
alter table public.trainer_notes drop constraint if exists trainer_notes_shape;
alter table public.trainer_notes add constraint trainer_notes_shape check (
  jsonb_typeof(data) = 'object' and data ->> 'id' = id and data ->> 'clientId' = client_id
);
revoke all on public.trainer_notes from anon;
grant select, insert, update, delete on public.trainer_notes to authenticated;
notify pgrst, 'reload schema';

-- 16. Pomiary wpisywane przez podopiecznego (waga, obwody) — lista selfMeasurements, zapis przez funkcję.
--     Trener ich nie nadpisze (może tylko ukryć flagą „hidden”), podopieczny nie zmieni niczego innego w profilu.
create or replace function public.add_measurement(p_client_id text, p_meas jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare m jsonb := '{}'::jsonb; k text; v numeric;
begin
  perform set_config('fitowa.rpc', '1', true);
  if not (is_trainer() or p_client_id in (select my_client_ids())) then raise exception 'Brak dostępu'; end if;
  if coalesce(p_meas ->> 'date', '') !~ '^\d{4}-\d{2}-\d{2}$' or (p_meas ->> 'date')::date > current_date + 1 then raise exception 'Zła data'; end if;
  foreach k in array array['weight', 'waist', 'hips', 'chest', 'arm', 'thigh'] loop
    if jsonb_typeof(p_meas -> k) = 'number' then
      v := (p_meas ->> k)::numeric;
      if v <= 0 or v > 400 then raise exception 'Zła wartość: %', k; end if;
      m := m || jsonb_build_object(k, v);
    end if;
  end loop;
  if m = '{}'::jsonb then raise exception 'Pusty pomiar'; end if;
  m := m || jsonb_build_object('id', left(coalesce(p_meas ->> 'id', md5(random()::text)), 40), 'date', p_meas ->> 'date', 'by', 'client')
         || case when length(coalesce(p_meas ->> 'note', '')) > 0 then jsonb_build_object('note', left(p_meas ->> 'note', 300)) else '{}'::jsonb end;
  update clients
  set data = jsonb_set(data, '{selfMeasurements}', coalesce(data -> 'selfMeasurements', '[]'::jsonb) || jsonb_build_array(m)),
      updated_at = now()
  where id = p_client_id;
end $$;
revoke all on function public.add_measurement from public, anon;
grant execute on function public.add_measurement to authenticated;

create or replace function public.guard_client_owned() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('fitowa.rpc', true), '') = '1' then return new; end if;
  new.data := new.data || jsonb_build_object(
    'habitLog', coalesce(old.data -> 'habitLog', '[]'::jsonb),
    'checkins', coalesce(old.data -> 'checkins', '[]'::jsonb),
    'inbox', coalesce((
      select jsonb_agg(o
        || case when exists (select 1 from jsonb_array_elements(coalesce(new.data -> 'inbox', '[]'::jsonb)) n
                             where n ->> 'id' = o ->> 'id' and (n ->> 'read')::boolean is true) then '{"read": true}'::jsonb else '{}'::jsonb end
        || case when exists (select 1 from jsonb_array_elements(coalesce(new.data -> 'inbox', '[]'::jsonb)) n
                             where n ->> 'id' = o ->> 'id' and (n ->> 'hidden')::boolean is true) then '{"hidden": true}'::jsonb else '{}'::jsonb end)
      from jsonb_array_elements(coalesce(old.data -> 'inbox', '[]'::jsonb)) o), '[]'::jsonb),
    'selfMeasurements', coalesce((
      select jsonb_agg(o
        || case when exists (select 1 from jsonb_array_elements(coalesce(new.data -> 'selfMeasurements', '[]'::jsonb)) n
                             where n ->> 'id' = o ->> 'id' and (n ->> 'hidden')::boolean is true) then '{"hidden": true}'::jsonb else '{}'::jsonb end)
      from jsonb_array_elements(coalesce(old.data -> 'selfMeasurements', '[]'::jsonb)) o), '[]'::jsonb));
  return new;
end $$;
notify pgrst, 'reload schema';

-- 17. Ankieta podopiecznego (zdrowie, styl życia, odżywianie, sport, cele) — zapis przez funkcję,
--     tylko przez samego podopiecznego albo trenera; zapis profilu przez trenera jej nie nadpisze.
create or replace function public.save_intake(p_client_id text, p_intake jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('fitowa.rpc', '1', true);
  if not (is_trainer() or p_client_id in (select my_client_ids())) then raise exception 'Brak dostępu'; end if;
  if jsonb_typeof(p_intake) <> 'object' or jsonb_typeof(p_intake -> 'answers') <> 'object' then raise exception 'Zła ankieta'; end if;
  if length(p_intake::text) > 60000 then raise exception 'Ankieta za długa'; end if;
  update clients
  set data = jsonb_set(data, '{intake}', jsonb_build_object(
        'answers', p_intake -> 'answers',
        'consentAt', coalesce(data #> '{intake,consentAt}', p_intake -> 'consentAt'),
        'completedAt', coalesce(data #> '{intake,completedAt}', to_jsonb(now())),
        'updatedAt', to_jsonb(now()))),
      updated_at = now()
  where id = p_client_id;
end $$;
revoke all on function public.save_intake from public, anon;
grant execute on function public.save_intake to authenticated;

create or replace function public.guard_client_intake() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('fitowa.rpc', true), '') = '1' then return new; end if;
  new.data := (new.data - 'intake') || case when old.data ? 'intake' then jsonb_build_object('intake', old.data -> 'intake') else '{}'::jsonb end;
  return new;
end $$;
drop trigger if exists guard_client_intake on public.clients;
create trigger guard_client_intake before update on public.clients
  for each row execute function public.guard_client_intake();
notify pgrst, 'reload schema';

-- 18. Pliki w ankiecie (zdjęcia, wyniki badań, PDF) — prywatny koszyk Storage „client-files”.
--     Folder = id podopiecznego; trener widzi i usuwa wszystko, podopieczny tylko swój folder.
--     Lista plików zapisuje się w ankiecie (save_intake) — tylko odnośniki do własnego folderu.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('client-files', 'client-files', false, 20971520, array['image/*', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists client_files_trainer on storage.objects;
create policy client_files_trainer on storage.objects for all to authenticated
  using (bucket_id = 'client-files' and public.is_trainer())
  with check (bucket_id = 'client-files' and public.is_trainer());

drop policy if exists client_files_client_read on storage.objects;
create policy client_files_client_read on storage.objects for select to authenticated
  using (bucket_id = 'client-files' and (storage.foldername(name))[1] in (select public.my_client_ids()));

drop policy if exists client_files_client_insert on storage.objects;
create policy client_files_client_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'client-files' and (storage.foldername(name))[1] in (select public.my_client_ids()));

drop policy if exists client_files_client_delete on storage.objects;
create policy client_files_client_delete on storage.objects for delete to authenticated
  using (bucket_id = 'client-files' and (storage.foldername(name))[1] in (select public.my_client_ids()));

create or replace function public.save_intake(p_client_id text, p_intake jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare files jsonb;
begin
  perform set_config('fitowa.rpc', '1', true);
  if not (is_trainer() or p_client_id in (select my_client_ids())) then raise exception 'Brak dostępu'; end if;
  if jsonb_typeof(p_intake) <> 'object' or jsonb_typeof(p_intake -> 'answers') <> 'object' then raise exception 'Zła ankieta'; end if;
  if length(p_intake::text) > 60000 then raise exception 'Ankieta za długa'; end if;
  -- pliki: najwyżej 30, tylko odnośniki do folderu tego podopiecznego (albo plik z przeglądarki „idb:”)
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', left(f ->> 'id', 64), 'ref', f ->> 'ref', 'name', left(coalesce(f ->> 'name', 'plik'), 120),
           'type', left(coalesce(f ->> 'type', ''), 60), 'size', case when jsonb_typeof(f -> 'size') = 'number' then f -> 'size' else '0'::jsonb end,
           'at', left(coalesce(f ->> 'at', ''), 40), 'kind', left(coalesce(f ->> 'kind', 'Inne'), 40))), '[]'::jsonb)
    into files
    from (select f from jsonb_array_elements(case when jsonb_typeof(p_intake -> 'files') = 'array' then p_intake -> 'files' else '[]'::jsonb end) f limit 30) t
    where jsonb_typeof(f) = 'object' and ((f ->> 'ref') like 'sb:' || p_client_id || '/%' or (f ->> 'ref') like 'idb:%');
  update clients
  set data = jsonb_set(data, '{intake}', jsonb_build_object(
        'answers', p_intake -> 'answers',
        'files', files,
        'consentAt', coalesce(data #> '{intake,consentAt}', p_intake -> 'consentAt'),
        'completedAt', coalesce(data #> '{intake,completedAt}', to_jsonb(now())),
        'updatedAt', to_jsonb(now()))),
      updated_at = now()
  where id = p_client_id;
end $$;
revoke all on function public.save_intake from public, anon;
grant execute on function public.save_intake to authenticated;
notify pgrst, 'reload schema';

-- 19. Wpisy podopiecznego: raport tygodniowy (weeklyReports), zdjęcia sylwetki (progressPhotos),
--     makro i kroki dzień po dniu (dayLog) — zapis tylko przez tę funkcję, przez samego podopiecznego albo trenera.
--     Podopieczny nie ustawia „przeczytane” (seenAt) ani komentarza trenera (coachNote) w raporcie, ani „ukryte” (hidden)
--     przy zdjęciu. Zapis profilu przez trenera nie nadpisuje tych list — trener może tylko oznaczyć raport jako
--     przeczytany, dopisać komentarz i ukryć zdjęcie. Najwyżej 400 ostatnich wpisów każdego rodzaju.
create or replace function public.save_client_entry(p_client_id text, p_kind text, p_entry jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  trainer boolean := is_trainer();
  e jsonb;
  old_e jsonb;
  key text;
  keyval text;
  k text;
  v numeric;
  lo numeric;
  hi numeric;
begin
  perform set_config('fitowa.rpc', '1', true); -- zapis przez funkcję podopiecznego (patrz guard_client_owned)
  if not (trainer or p_client_id in (select my_client_ids())) then raise exception 'Brak dostępu'; end if;
  if jsonb_typeof(p_entry) is distinct from 'object' then raise exception 'Nieprawidłowy wpis'; end if;
  key := case p_kind when 'dayLog' then 'date' when 'weeklyReports' then 'id' when 'progressPhotos' then 'id' end;
  if key is null then raise exception 'Nieznany rodzaj wpisu: %', p_kind; end if;
  keyval := p_entry ->> key;
  if key = 'id' and (coalesce(keyval, '') = '' or length(keyval) > 64) then raise exception 'Brak id wpisu'; end if;
  -- dotychczasowy wpis o tym samym kluczu (poprawka) — zostają z niego pola trenera
  select x into old_e from clients c,
    jsonb_array_elements(case when jsonb_typeof(c.data -> p_kind) = 'array' then c.data -> p_kind else '[]'::jsonb end) x
  where c.id = p_client_id and x ->> key = keyval limit 1;

  if p_kind = 'weeklyReports' then
    if coalesce(p_entry ->> 'week', '') !~ '^\d{4}-\d{2}-\d{2}$' or (p_entry ->> 'week')::date > current_date + 7
       or (p_entry ->> 'week')::date < date '2000-01-01' then raise exception 'Zły tydzień'; end if;
    e := jsonb_build_object('id', keyval, 'week', p_entry ->> 'week', 'at', coalesce(old_e -> 'at', to_jsonb(now())));
    foreach k in array array['sleep', 'stress', 'energy', 'adherence', 'weight', 'steps'] loop
      if p_entry ? k and jsonb_typeof(p_entry -> k) <> 'null' then
        if jsonb_typeof(p_entry -> k) <> 'number' then raise exception 'Zła wartość: %', k; end if;
        v := (p_entry ->> k)::numeric;
        lo := case k when 'weight' then 20 when 'steps' then 0 else 1 end;
        hi := case k when 'weight' then 400 when 'steps' then 100000 else 5 end;
        if v < lo or v > hi then raise exception 'Zła wartość: %', k; end if;
        e := e || jsonb_build_object(k, v);
      end if;
    end loop;
    if length(coalesce(p_entry ->> 'comment', '')) > 2000 then raise exception 'Komentarz za długi (najwyżej 2000 znaków)'; end if;
    if length(trim(coalesce(p_entry ->> 'comment', ''))) > 0 then e := e || jsonb_build_object('comment', p_entry ->> 'comment'); end if;
    if jsonb_typeof(p_entry -> 'photoIds') = 'array' then
      if jsonb_array_length(p_entry -> 'photoIds') > 3 then raise exception 'Najwyżej 3 zdjęcia w raporcie'; end if;
      e := e || jsonb_build_object('photoIds', coalesce((select jsonb_agg(left(x #>> '{}', 64)) from jsonb_array_elements(p_entry -> 'photoIds') x
                                                         where jsonb_typeof(x) = 'string'), '[]'::jsonb));
    end if;
    -- pola trenera: trener ustawia je sam, podopieczny ich nie zmienia (zostają z poprzedniej wersji raportu)
    e := e || jsonb_strip_nulls(jsonb_build_object(
      'seenAt', case when trainer then left(p_entry ->> 'seenAt', 40) else old_e ->> 'seenAt' end,
      'coachNote', case when trainer then left(p_entry ->> 'coachNote', 2000) else old_e ->> 'coachNote' end));

  elsif p_kind = 'progressPhotos' then
    if coalesce(p_entry ->> 'date', '') !~ '^\d{4}-\d{2}-\d{2}$' or (p_entry ->> 'date')::date > current_date + 1 then raise exception 'Zła data'; end if;
    -- tylko plik z folderu tego podopiecznego w magazynie albo z pamięci przeglądarki
    if length(coalesce(p_entry ->> 'ref', '')) > 300
       or not ((p_entry ->> 'ref') like 'sb:' || p_client_id || '/%' or (p_entry ->> 'ref') like 'idb:%')
       or (p_entry ->> 'ref') like '%..%' then raise exception 'Zły plik zdjęcia'; end if;
    if coalesce(p_entry ->> 'pose', '') not in ('przód', 'bok', 'tył', 'inne') then raise exception 'Zła poza'; end if;
    e := jsonb_build_object('id', keyval, 'date', p_entry ->> 'date', 'ref', p_entry ->> 'ref', 'pose', p_entry ->> 'pose',
                            'at', coalesce(old_e -> 'at', to_jsonb(now())));
    if (case when trainer then (p_entry ->> 'hidden') else (old_e ->> 'hidden') end) = 'true' then
      e := e || '{"hidden": true}'::jsonb;
    end if;

  else -- dayLog: jeden wpis na dzień
    if coalesce(keyval, '') !~ '^\d{4}-\d{2}-\d{2}$' or keyval::date > current_date + 1 then raise exception 'Zła data'; end if;
    e := jsonb_build_object('date', keyval);
    foreach k in array array['protein', 'kcal', 'steps', 'water'] loop
      if p_entry ? k and jsonb_typeof(p_entry -> k) <> 'null' then
        if jsonb_typeof(p_entry -> k) <> 'number' then raise exception 'Zła wartość: %', k; end if;
        v := (p_entry ->> k)::numeric;
        hi := case k when 'protein' then 500 when 'kcal' then 10000 when 'steps' then 100000 else 15 end;
        if v < 0 or v > hi then raise exception 'Zła wartość: %', k; end if;
        e := e || jsonb_build_object(k, v);
      end if;
    end loop;
  end if;

  update clients
  set data = jsonb_set(data, array[p_kind],
        coalesce((select jsonb_agg(x order by ord) from (
          select x, ord from jsonb_array_elements(case when jsonb_typeof(data -> p_kind) = 'array' then data -> p_kind else '[]'::jsonb end)
            with ordinality t(x, ord)
          where x ->> key is distinct from keyval
          order by ord desc limit 399) s), '[]'::jsonb)
        || jsonb_build_array(e)),
      updated_at = now()
  where id = p_client_id;
end $$;
revoke all on function public.save_client_entry from public, anon;
grant execute on function public.save_client_entry to authenticated;

-- Strażnik profilu (wersja z sekcji 16 + wpisy podopiecznego z tej sekcji).
create or replace function public.guard_client_owned() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('fitowa.rpc', true), '') = '1' then return new; end if;
  new.data := new.data || jsonb_build_object(
    'habitLog', coalesce(old.data -> 'habitLog', '[]'::jsonb),
    'checkins', coalesce(old.data -> 'checkins', '[]'::jsonb),
    'inbox', coalesce((
      select jsonb_agg(o
        || case when exists (select 1 from jsonb_array_elements(coalesce(new.data -> 'inbox', '[]'::jsonb)) n
                             where n ->> 'id' = o ->> 'id' and (n ->> 'read')::boolean is true) then '{"read": true}'::jsonb else '{}'::jsonb end
        || case when exists (select 1 from jsonb_array_elements(coalesce(new.data -> 'inbox', '[]'::jsonb)) n
                             where n ->> 'id' = o ->> 'id' and (n ->> 'hidden')::boolean is true) then '{"hidden": true}'::jsonb else '{}'::jsonb end)
      from jsonb_array_elements(coalesce(old.data -> 'inbox', '[]'::jsonb)) o), '[]'::jsonb),
    'selfMeasurements', coalesce((
      select jsonb_agg(o
        || case when exists (select 1 from jsonb_array_elements(coalesce(new.data -> 'selfMeasurements', '[]'::jsonb)) n
                             where n ->> 'id' = o ->> 'id' and (n ->> 'hidden')::boolean is true) then '{"hidden": true}'::jsonb else '{}'::jsonb end)
      from jsonb_array_elements(coalesce(old.data -> 'selfMeasurements', '[]'::jsonb)) o), '[]'::jsonb),
    -- raporty: treść od podopiecznego; „przeczytane” i komentarz — z zapisu trenera (gdy ma ten raport u siebie)
    'weeklyReports', coalesce((
      select jsonb_agg(case when n is null then o
                            else (o - 'seenAt' - 'coachNote') || jsonb_strip_nulls(jsonb_build_object(
                                   'seenAt', left(n ->> 'seenAt', 40), 'coachNote', left(n ->> 'coachNote', 2000))) end order by ord)
      from jsonb_array_elements(case when jsonb_typeof(old.data -> 'weeklyReports') = 'array' then old.data -> 'weeklyReports' else '[]'::jsonb end)
             with ordinality t(o, ord)
      left join lateral (select n from jsonb_array_elements(case when jsonb_typeof(new.data -> 'weeklyReports') = 'array' then new.data -> 'weeklyReports' else '[]'::jsonb end) n
                         where n ->> 'id' = o ->> 'id' limit 1) m on true), '[]'::jsonb),
    -- zdjęcia: trener może tylko ukryć / odkryć
    'progressPhotos', coalesce((
      select jsonb_agg(case when n is null then o
                            else (o - 'hidden') || case when (n ->> 'hidden') = 'true' then '{"hidden": true}'::jsonb else '{}'::jsonb end end order by ord)
      from jsonb_array_elements(case when jsonb_typeof(old.data -> 'progressPhotos') = 'array' then old.data -> 'progressPhotos' else '[]'::jsonb end)
             with ordinality t(o, ord)
      left join lateral (select n from jsonb_array_elements(case when jsonb_typeof(new.data -> 'progressPhotos') = 'array' then new.data -> 'progressPhotos' else '[]'::jsonb end) n
                         where n ->> 'id' = o ->> 'id' limit 1) m on true), '[]'::jsonb),
    'dayLog', coalesce(old.data -> 'dayLog', '[]'::jsonb));
  return new;
end $$;
notify pgrst, 'reload schema';

-- 20. Powiadomienia push na telefon (Web Push) — instrukcja krok po kroku: supabase/PUSH.md.
--     WYMAGA rozszerzeń pg_net (wysyłka z bazy) i — dla porannych przypomnień — pg_cron:
--     Supabase → Database → Extensions → włącz „pg_net” i „pg_cron”, potem uruchom tę sekcję (ponownie można).
--     Bez rozszerzeń sekcja też się wykona: zapis danych działa normalnie, tylko powiadomienia nie wychodzą.
--     Telefon zapisuje swoją subskrypcję (push_subscriptions); zdarzenia w danych wywołują funkcję Edge „send-push”,
--     która wysyła powiadomienie. Powiadomienie nigdy nie blokuje ani nie cofa zapisu.
create table if not exists public.push_subscriptions (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  endpoint text not null unique,
  keys jsonb not null,
  role text not null check (role in ('trainer', 'client')),
  client_id text,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_client_idx on public.push_subscriptions (client_id);
alter table public.push_subscriptions enable row level security;
-- każdy widzi i usuwa tylko subskrypcje swoich urządzeń; dodanie — przez funkcję save_push_subscription
drop policy if exists own_read on public.push_subscriptions;
create policy own_read on public.push_subscriptions for select to authenticated using (user_id = auth.uid());
drop policy if exists own_delete on public.push_subscriptions;
create policy own_delete on public.push_subscriptions for delete to authenticated using (user_id = auth.uid());
revoke all on public.push_subscriptions from anon, authenticated;
grant select, delete on public.push_subscriptions to authenticated;

-- Ustawienia wysyłki: adres funkcji Edge i wspólny sekret (baza → funkcja). Nikt z aplikacji ich nie czyta.
-- Sekret do wklejenia w Edge Functions → Secrets (PUSH_HOOK_SECRET): select value from public.push_config where key = 'secret';
create table if not exists public.push_config (key text primary key, value text not null);
alter table public.push_config enable row level security;
revoke all on public.push_config from anon, authenticated;
insert into public.push_config (key, value) values
  ('url', 'https://pmsspumbjsapjqkvjscz.supabase.co/functions/v1/send-push'),
  ('secret', replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
on conflict (key) do nothing;
-- ostatnio wysłane (bez dubli, np. seria 8 wizyt = jedno powiadomienie)
create table if not exists public.push_log (key text primary key, at timestamptz not null default now());
alter table public.push_log enable row level security;
revoke all on public.push_log from anon, authenticated;

-- Telefon włącza powiadomienia: zapis (albo przepisanie na to konto) subskrypcji tego urządzenia.
create or replace function public.save_push_subscription(p_endpoint text, p_keys jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare r text; cid text;
begin
  if auth.uid() is null then raise exception 'Brak dostępu'; end if;
  if coalesce(p_endpoint, '') !~ '^https://' or length(p_endpoint) > 1000
     or jsonb_typeof(p_keys -> 'p256dh') <> 'string' or jsonb_typeof(p_keys -> 'auth') <> 'string'
     or length(p_keys ->> 'p256dh') > 200 or length(p_keys ->> 'auth') > 100 then raise exception 'Zła subskrypcja'; end if;
  if is_trainer() then r := 'trainer';
  else
    select id into cid from my_client_ids() id limit 1;
    if cid is null then raise exception 'Brak dostępu'; end if;
    r := 'client';
  end if;
  insert into push_subscriptions (user_id, endpoint, keys, role, client_id)
  values (auth.uid(), p_endpoint, jsonb_build_object('p256dh', p_keys ->> 'p256dh', 'auth', p_keys ->> 'auth'), r, cid)
  on conflict (endpoint) do update set user_id = excluded.user_id, keys = excluded.keys, role = excluded.role, client_id = excluded.client_id;
  return r;
end $$;
revoke all on function public.save_push_subscription from public, anon;
grant execute on function public.save_push_subscription to authenticated;

-- Funkcja Edge zgłasza wygasłe subskrypcje (telefon wyłączył powiadomienia / odinstalował aplikację).
create or replace function public.push_gone(p_secret text, p_endpoints text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_secret is null or p_secret is distinct from (select value from push_config where key = 'secret') then raise exception 'Brak dostępu'; end if;
  delete from push_subscriptions where endpoint = any (p_endpoints);
end $$;
revoke all on function public.push_gone from public;
grant execute on function public.push_gone to anon, authenticated;

-- Wysyłka: do trenera (p_role = 'trainer') albo do podopiecznego (p_role = 'client', p_client_id).
-- p_once: ten sam klucz w ciągu 3 minut = bez powtórnego powiadomienia.
create or replace function public.push_send(p_role text, p_client_id text, p_title text, p_body text, p_url text, p_tag text, p_once text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare subs jsonb; cfg_url text; cfg_secret text;
begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'net' and p.proname = 'http_post') then
    return; -- pg_net nie jest włączone — bez powiadomień
  end if;
  select value into cfg_url from push_config where key = 'url';
  select value into cfg_secret from push_config where key = 'secret';
  if coalesce(cfg_url, '') = '' or coalesce(cfg_secret, '') = '' then return; end if;
  select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'keys', s.keys)) into subs
  from push_subscriptions s
  where (p_role = 'trainer' and s.role = 'trainer' and s.user_id in (select user_id from trainers))
     or (p_role = 'client' and s.role = 'client' and s.client_id = p_client_id);
  if subs is null then return; end if;
  if p_once is not null then
    delete from push_log where at < now() - interval '1 day';
    if exists (select 1 from push_log where key = p_role || ':' || coalesce(p_client_id, '') || ':' || p_once and at > now() - interval '3 minutes') then return; end if;
    insert into push_log (key, at) values (p_role || ':' || coalesce(p_client_id, '') || ':' || p_once, now())
    on conflict (key) do update set at = excluded.at;
  end if;
  perform net.http_post(
    url := cfg_url,
    body := jsonb_build_object('subscriptions', subs, 'title', left(p_title, 80), 'body', left(coalesce(p_body, ''), 180),
                               'url', coalesce(p_url, '/app/'), 'tag', p_tag),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', cfg_secret),
    timeout_milliseconds := 8000);
exception when others then
  raise warning 'push_send: %', sqlerrm; -- powiadomienie nigdy nie psuje zapisu
end $$;
revoke all on function public.push_send from public, anon, authenticated;

create or replace function public.push_first_name(p_client_id text) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(split_part(data ->> 'name', ' ', 1), 'Podopieczny') from clients where id = p_client_id;
$$;
revoke all on function public.push_first_name from public, anon, authenticated;

create or replace function public.push_dm(d text) returns text language sql immutable as $$
  select case when d ~ '^\d{4}-\d{2}-\d{2}$' then substr(d, 9, 2) || '.' || substr(d, 6, 2) else coalesce(d, '') end;
$$;

-- Profil podopiecznego: wiadomość, ankieta, raport tygodniowy (→ trener); odpowiedź trenera (→ podopieczny).
create or replace function public.push_on_clients() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record; x jsonb; trainer boolean := is_trainer();
begin
  if (select count(*) from new_rows) > 20 then return null; end if; -- import / przywracanie kopii — bez powiadomień
  for r in select n.id, n.data nd, o.data od from new_rows n join old_rows o on o.id = n.id loop
    if not trainer then
      for x in select e from jsonb_array_elements(case when jsonb_typeof(r.nd -> 'inbox') = 'array' then r.nd -> 'inbox' else '[]'::jsonb end) e
               where not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(r.od -> 'inbox') = 'array' then r.od -> 'inbox' else '[]'::jsonb end) f where f ->> 'id' = e ->> 'id')
      loop
        perform push_send('trainer', r.id, 'Wiadomość: ' || push_first_name(r.id), x ->> 'text', '/app/?c=' || r.id || '&t=Przegląd', 'inbox-' || r.id);
      end loop;
      if r.nd #>> '{intake,updatedAt}' is distinct from r.od #>> '{intake,updatedAt}' and r.nd ? 'intake' then
        perform push_send('trainer', r.id, 'Ankieta: ' || push_first_name(r.id),
          case when r.od ? 'intake' then 'Zaktualizowana ankieta' else 'Nowa ankieta do przejrzenia' end,
          '/app/?c=' || r.id || '&t=Profil', 'intake-' || r.id, 'intake');
      end if;
      for x in select e from jsonb_array_elements(case when jsonb_typeof(r.nd -> 'weeklyReports') = 'array' then r.nd -> 'weeklyReports' else '[]'::jsonb end) e
               where not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(r.od -> 'weeklyReports') = 'array' then r.od -> 'weeklyReports' else '[]'::jsonb end) f where f ->> 'id' = e ->> 'id')
      loop
        perform push_send('trainer', r.id, 'Raport tygodniowy: ' || push_first_name(r.id), coalesce(left(x ->> 'comment', 140), 'Tydzień od ' || push_dm(x ->> 'week')),
          '/app/?c=' || r.id || '&t=Przegląd', 'report-' || r.id);
      end loop;
    else
      for x in select e from jsonb_array_elements(case when jsonb_typeof(r.nd -> 'replies') = 'array' then r.nd -> 'replies' else '[]'::jsonb end) e
               where not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(r.od -> 'replies') = 'array' then r.od -> 'replies' else '[]'::jsonb end) f where f ->> 'id' = e ->> 'id')
      loop
        perform push_send('client', r.id, 'Odpowiedź od trenera', x ->> 'text', '/app/', 'reply');
      end loop;
    end if;
  end loop;
  return null;
exception when others then
  raise warning 'push_on_clients: %', sqlerrm;
  return null;
end $$;
drop trigger if exists push_clients on public.clients;
create trigger push_clients after update on public.clients
  referencing old table as old_rows new table as new_rows for each statement execute function public.push_on_clients();

-- Treningi: ból ≥ 5 (→ trener), komentarz trenera do treningu (→ podopieczny).
create or replace function public.push_on_sessions() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record; trainer boolean := is_trainer();
begin
  if (select count(*) from new_rows) > 20 then return null; end if;
  for r in
    select n.client_id, n.data nd, null::jsonb od from new_rows n where tg_op = 'INSERT'
  loop
    if not trainer and jsonb_typeof(r.nd -> 'pain') = 'number' and (r.nd ->> 'pain')::numeric >= 5 then
      perform push_send('trainer', r.client_id, 'Ból ' || (r.nd ->> 'pain') || '/10 — ' || push_first_name(r.client_id),
        coalesce(r.nd ->> 'workoutName', 'Trening') || ' · ' || push_dm(r.nd ->> 'date'), '/app/?c=' || r.client_id || '&t=Treningi', 'pain-' || r.client_id);
    end if;
  end loop;
  if tg_op = 'UPDATE' then
    for r in select n.client_id, n.data nd, o.data od from new_rows n join old_rows o on o.id = n.id loop
      if not trainer and jsonb_typeof(r.nd -> 'pain') = 'number' and (r.nd ->> 'pain')::numeric >= 5
         and coalesce((case when jsonb_typeof(r.od -> 'pain') = 'number' then (r.od ->> 'pain')::numeric end), 0) < 5 then
        perform push_send('trainer', r.client_id, 'Ból ' || (r.nd ->> 'pain') || '/10 — ' || push_first_name(r.client_id),
          coalesce(r.nd ->> 'workoutName', 'Trening') || ' · ' || push_dm(r.nd ->> 'date'), '/app/?c=' || r.client_id || '&t=Treningi', 'pain-' || r.client_id);
      end if;
      if trainer and length(trim(coalesce(r.nd ->> 'coachNote', ''))) > 0 and (r.nd ->> 'coachNote') is distinct from (r.od ->> 'coachNote') then
        perform push_send('client', r.client_id, 'Trener skomentował trening', r.nd ->> 'coachNote', '/app/', 'note-' || (r.nd ->> 'id'));
      end if;
    end loop;
  end if;
  return null;
exception when others then
  raise warning 'push_on_sessions: %', sqlerrm;
  return null;
end $$;
drop trigger if exists push_sessions_ins on public.sessions;
create trigger push_sessions_ins after insert on public.sessions
  referencing new table as new_rows for each statement execute function public.push_on_sessions();
drop trigger if exists push_sessions_upd on public.sessions;
create trigger push_sessions_upd after update on public.sessions
  referencing old table as old_rows new table as new_rows for each statement execute function public.push_on_sessions();

-- Plany: nowy trening zadany na dzień (trening dodatkowy z datą) → podopieczny.
create or replace function public.push_on_plans() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record; w record;
begin
  if not is_trainer() or (select count(*) from new_rows) > 20 then return null; end if;
  for r in select n.client_id, n.data nd from new_rows n where (n.data ->> 'extra') = 'true' loop
    for w in
      select k from jsonb_array_elements(case when jsonb_typeof(r.nd -> 'weeks') = 'array' then r.nd -> 'weeks' else '[]'::jsonb end) wk,
                    jsonb_array_elements(case when jsonb_typeof(wk -> 'workouts') = 'array' then wk -> 'workouts' else '[]'::jsonb end) k
      where (k ->> 'date') ~ '^\d{4}-\d{2}-\d{2}$' and (k ->> 'date')::date >= current_date
    loop
      -- wysyłka raz na trening i termin (kolejne zapisy planu nie powtarzają powiadomienia)
      if not exists (select 1 from push_log where key = 'client:' || r.client_id || ':wo-' || (w.k ->> 'id') || '-' || (w.k ->> 'date')) then
        perform push_send('client', r.client_id, 'Nowy trening na ' || push_dm(w.k ->> 'date'), coalesce(w.k ->> 'name', 'Trening'), '/app/',
          'workout', 'wo-' || (w.k ->> 'id') || '-' || (w.k ->> 'date'));
        update push_log set at = now() + interval '30 days' where key = 'client:' || r.client_id || ':wo-' || (w.k ->> 'id') || '-' || (w.k ->> 'date');
      end if;
    end loop;
  end loop;
  return null;
exception when others then
  raise warning 'push_on_plans: %', sqlerrm;
  return null;
end $$;
drop trigger if exists push_plans_ins on public.plans;
create trigger push_plans_ins after insert on public.plans
  referencing new table as new_rows for each statement execute function public.push_on_plans();
drop trigger if exists push_plans_upd on public.plans;
create trigger push_plans_upd after update on public.plans
  referencing new table as new_rows for each statement execute function public.push_on_plans();

-- Wizyty: nowa, zmiana terminu, odwołanie → podopieczny (seria = jedno powiadomienie).
create or replace function public.push_appt_event(p_client_id text, nd jsonb, od jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare once text; series boolean;
begin
  if (nd ->> 'date') !~ '^\d{4}-\d{2}-\d{2}$' or (nd ->> 'date')::date < current_date then return; end if;
  series := coalesce(nd ->> 'seriesId', '') <> '';
  once := case when series then 'appt-s-' || split_part(nd ->> 'seriesId', ':', 1) else 'appt-' || (nd ->> 'id') end;
  if od is null and (nd ->> 'status') = 'planned' then
    perform push_send('client', p_client_id, 'Nowa wizyta: ' || push_dm(nd ->> 'date') || ' ' || coalesce(nd ->> 'time', ''),
      case when series then 'Co tydzień o tej porze' else coalesce(nd ->> 'location', 'Do zobaczenia!') end, '/app/', 'appt', once);
  elsif od is not null and (nd ->> 'status') = 'planned'
        and ((nd ->> 'date') is distinct from (od ->> 'date') or (nd ->> 'time') is distinct from (od ->> 'time')) then
    perform push_send('client', p_client_id, 'Zmiana terminu: ' || push_dm(nd ->> 'date') || ' ' || coalesce(nd ->> 'time', ''),
      'Było: ' || push_dm(od ->> 'date') || ' ' || coalesce(od ->> 'time', ''), '/app/', 'appt', once || '-m');
  elsif od is not null and (nd ->> 'status') = 'cancel' and (od ->> 'status') = 'planned' then
    perform push_send('client', p_client_id, 'Wizyta odwołana: ' || push_dm(nd ->> 'date') || ' ' || coalesce(nd ->> 'time', ''),
      'Trener odwołał wizytę', '/app/', 'appt', once || '-c');
  end if;
end $$;
revoke all on function public.push_appt_event from public, anon, authenticated;

create or replace function public.push_on_appointments() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if not is_trainer() or (select count(*) from new_rows) > 30 then return null; end if;
  if tg_op = 'INSERT' then
    for r in select n.client_id, n.data nd from new_rows n loop
      perform push_appt_event(r.client_id, r.nd, null);
    end loop;
  else
    for r in select n.client_id, n.data nd, o.data od from new_rows n join old_rows o on o.id = n.id loop
      perform push_appt_event(r.client_id, r.nd, r.od);
    end loop;
  end if;
  return null;
exception when others then
  raise warning 'push_on_appointments: %', sqlerrm;
  return null;
end $$;
drop trigger if exists push_appointments_ins on public.appointments;
create trigger push_appointments_ins after insert on public.appointments
  referencing new table as new_rows for each statement execute function public.push_on_appointments();
drop trigger if exists push_appointments_upd on public.appointments;
create trigger push_appointments_upd after update on public.appointments
  referencing old table as old_rows new table as new_rows for each statement execute function public.push_on_appointments();

-- Poranne przypomnienie „Masz dziś trening” (7:00 czasu polskiego): wizyta albo trening zadany / z planu na dziś.
create or replace function public.push_daily_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; today date := (now() at time zone 'Europe/Warsaw')::date;
begin
  for r in
    select c.id,
      (select min(a.data ->> 'time') from appointments a where a.client_id = c.id and a.data ->> 'date' = today::text and a.data ->> 'status' = 'planned') appt_time,
      (select k ->> 'name' from plans p,
              jsonb_array_elements(case when jsonb_typeof(p.data -> 'weeks') = 'array' then p.data -> 'weeks' else '[]'::jsonb end) with ordinality wk(w, wi),
              jsonb_array_elements(case when jsonb_typeof(w -> 'workouts') = 'array' then w -> 'workouts' else '[]'::jsonb end) k
        where p.client_id = c.id
          and (k ->> 'date' = today::text
               or ((p.data ->> 'active') = 'true' and coalesce(p.data ->> 'extra', '') <> 'true' and (p.data ->> 'startDate') ~ '^\d{4}-\d{2}-\d{2}$'
                   and (k ->> 'day') ~ '^[1-7]$'
                   and date_trunc('week', (p.data ->> 'startDate')::date)::date + ((wi - 1) * 7 + (k ->> 'day')::int - 1)::int = today))
        limit 1) wo_name
    from clients c
    where coalesce(c.data ->> 'status', 'aktywny') = 'aktywny'
      and exists (select 1 from push_subscriptions s where s.role = 'client' and s.client_id = c.id)
      and not exists (select 1 from sessions s where s.client_id = c.id and s.data ->> 'date' = today::text)
  loop
    continue when r.appt_time is null and r.wo_name is null;
    perform push_send('client', r.id, 'Masz dziś trening',
      case when r.appt_time is not null then 'Wizyta o ' || r.appt_time else r.wo_name end, '/app/', 'daily', 'daily-' || today);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.push_daily_reminders from public, anon, authenticated;

-- Harmonogram (pg_cron, w UTC): 5:00 i 6:00 UTC = 7:00 w Polsce latem / zimą; funkcja wysyła tylko o 7:00 czasu polskiego.
-- Bez przypomnień: select cron.unschedule('fitowa-push-daily');
create or replace function public.push_daily_tick() returns void
language plpgsql security definer set search_path = public as $$
begin
  if extract(hour from now() at time zone 'Europe/Warsaw') = 7 then perform push_daily_reminders(); end if;
end $$;
revoke all on function public.push_daily_tick from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('fitowa-push-daily', '0 5,6 * * *', 'select public.push_daily_tick()');
  else
    raise notice 'pg_cron nie jest włączone — poranne przypomnienia wyłączone (Database → Extensions → pg_cron, potem uruchom sekcję 20 ponownie).';
  end if;
end $$;
notify pgrst, 'reload schema';

-- 21. Przypomnienie o samopoczuciu codziennie o 8:00 (czas polski) — tylko podopiecznym, którzy mają włączone
--     powiadomienia i jeszcze nie wypełnili dzisiejszego „Jak się dziś czujesz?”. Wymaga sekcji 20 (pg_net, pg_cron).
create or replace function public.push_checkin_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; today date := (now() at time zone 'Europe/Warsaw')::date;
begin
  for r in
    select c.id from clients c
    where coalesce(c.data ->> 'status', 'aktywny') = 'aktywny'
      and exists (select 1 from push_subscriptions s where s.role = 'client' and s.client_id = c.id)
      and not exists (
        select 1 from jsonb_array_elements(case when jsonb_typeof(c.data -> 'checkins') = 'array' then c.data -> 'checkins' else '[]'::jsonb end) ci
        where ci ->> 'date' = today::text)
  loop
    perform push_send('client', r.id, 'Jak się dziś czujesz?', 'Zaznacz sen, energię, mięśnie, stres i nastrój — 10 sekund.', '/app/', 'checkin', 'checkin-' || today);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.push_checkin_reminders from public, anon, authenticated;

-- Harmonogram (pg_cron, w UTC): 5, 6 i 7 UTC pokrywa 7:00 i 8:00 w Polsce latem i zimą;
-- funkcja sprawdza godzinę polską: 7:00 → „Masz dziś trening”, 8:00 → samopoczucie.
create or replace function public.push_daily_tick() returns void
language plpgsql security definer set search_path = public as $$
declare h int := extract(hour from now() at time zone 'Europe/Warsaw');
begin
  if h = 7 then perform push_daily_reminders(); end if;
  if h = 8 then perform push_checkin_reminders(); end if;
end $$;
revoke all on function public.push_daily_tick from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('fitowa-push-daily', '0 5,6,7 * * *', 'select public.push_daily_tick()');
  else
    raise notice 'pg_cron nie jest włączone — przypomnienia wyłączone (Database → Extensions → pg_cron, potem uruchom sekcje 20 i 21 ponownie).';
  end if;
end $$;
notify pgrst, 'reload schema';

-- 22. Żywienie dzień po dniu (dayLog): oprócz białka, kcal, kroków i wody także tłuszcze (fat), węglowodany (carbs)
--     i zrzut ekranu z aplikacji do liczenia kalorii (shot = plik w koszyku „client-files”, folder podopiecznego — sekcja 18).
--     Ta sama funkcja co w sekcji 19, rozszerzona tylko w części dayLog. Można uruchomić ponownie.
--     Zadania dzienne (habits / habitLog) nie wymagają zmian — działają przez save_habit_day (sekcja 10).
create or replace function public.save_client_entry(p_client_id text, p_kind text, p_entry jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  trainer boolean := is_trainer();
  e jsonb;
  old_e jsonb;
  key text;
  keyval text;
  k text;
  v numeric;
  lo numeric;
  hi numeric;
begin
  perform set_config('fitowa.rpc', '1', true); -- zapis przez funkcję podopiecznego (patrz guard_client_owned)
  if not (trainer or p_client_id in (select my_client_ids())) then raise exception 'Brak dostępu'; end if;
  if jsonb_typeof(p_entry) is distinct from 'object' then raise exception 'Nieprawidłowy wpis'; end if;
  key := case p_kind when 'dayLog' then 'date' when 'weeklyReports' then 'id' when 'progressPhotos' then 'id' end;
  if key is null then raise exception 'Nieznany rodzaj wpisu: %', p_kind; end if;
  keyval := p_entry ->> key;
  if key = 'id' and (coalesce(keyval, '') = '' or length(keyval) > 64) then raise exception 'Brak id wpisu'; end if;
  -- dotychczasowy wpis o tym samym kluczu (poprawka) — zostają z niego pola trenera
  select x into old_e from clients c,
    jsonb_array_elements(case when jsonb_typeof(c.data -> p_kind) = 'array' then c.data -> p_kind else '[]'::jsonb end) x
  where c.id = p_client_id and x ->> key = keyval limit 1;

  if p_kind = 'weeklyReports' then
    if coalesce(p_entry ->> 'week', '') !~ '^\d{4}-\d{2}-\d{2}$' or (p_entry ->> 'week')::date > current_date + 7
       or (p_entry ->> 'week')::date < date '2000-01-01' then raise exception 'Zły tydzień'; end if;
    e := jsonb_build_object('id', keyval, 'week', p_entry ->> 'week', 'at', coalesce(old_e -> 'at', to_jsonb(now())));
    foreach k in array array['sleep', 'stress', 'energy', 'adherence', 'weight', 'steps'] loop
      if p_entry ? k and jsonb_typeof(p_entry -> k) <> 'null' then
        if jsonb_typeof(p_entry -> k) <> 'number' then raise exception 'Zła wartość: %', k; end if;
        v := (p_entry ->> k)::numeric;
        lo := case k when 'weight' then 20 when 'steps' then 0 else 1 end;
        hi := case k when 'weight' then 400 when 'steps' then 100000 else 5 end;
        if v < lo or v > hi then raise exception 'Zła wartość: %', k; end if;
        e := e || jsonb_build_object(k, v);
      end if;
    end loop;
    if length(coalesce(p_entry ->> 'comment', '')) > 2000 then raise exception 'Komentarz za długi (najwyżej 2000 znaków)'; end if;
    if length(trim(coalesce(p_entry ->> 'comment', ''))) > 0 then e := e || jsonb_build_object('comment', p_entry ->> 'comment'); end if;
    if jsonb_typeof(p_entry -> 'photoIds') = 'array' then
      if jsonb_array_length(p_entry -> 'photoIds') > 3 then raise exception 'Najwyżej 3 zdjęcia w raporcie'; end if;
      e := e || jsonb_build_object('photoIds', coalesce((select jsonb_agg(left(x #>> '{}', 64)) from jsonb_array_elements(p_entry -> 'photoIds') x
                                                         where jsonb_typeof(x) = 'string'), '[]'::jsonb));
    end if;
    -- pola trenera: trener ustawia je sam, podopieczny ich nie zmienia (zostają z poprzedniej wersji raportu)
    e := e || jsonb_strip_nulls(jsonb_build_object(
      'seenAt', case when trainer then left(p_entry ->> 'seenAt', 40) else old_e ->> 'seenAt' end,
      'coachNote', case when trainer then left(p_entry ->> 'coachNote', 2000) else old_e ->> 'coachNote' end));

  elsif p_kind = 'progressPhotos' then
    if coalesce(p_entry ->> 'date', '') !~ '^\d{4}-\d{2}-\d{2}$' or (p_entry ->> 'date')::date > current_date + 1 then raise exception 'Zła data'; end if;
    -- tylko plik z folderu tego podopiecznego w magazynie albo z pamięci przeglądarki
    if length(coalesce(p_entry ->> 'ref', '')) > 300
       or not ((p_entry ->> 'ref') like 'sb:' || p_client_id || '/%' or (p_entry ->> 'ref') like 'idb:%')
       or (p_entry ->> 'ref') like '%..%' then raise exception 'Zły plik zdjęcia'; end if;
    if coalesce(p_entry ->> 'pose', '') not in ('przód', 'bok', 'tył', 'inne') then raise exception 'Zła poza'; end if;
    e := jsonb_build_object('id', keyval, 'date', p_entry ->> 'date', 'ref', p_entry ->> 'ref', 'pose', p_entry ->> 'pose',
                            'at', coalesce(old_e -> 'at', to_jsonb(now())));
    if (case when trainer then (p_entry ->> 'hidden') else (old_e ->> 'hidden') end) = 'true' then
      e := e || '{"hidden": true}'::jsonb;
    end if;

  else -- dayLog: jeden wpis na dzień
    if coalesce(keyval, '') !~ '^\d{4}-\d{2}-\d{2}$' or keyval::date > current_date + 1 then raise exception 'Zła data'; end if;
    e := jsonb_build_object('date', keyval);
    foreach k in array array['protein', 'kcal', 'steps', 'water', 'fat', 'carbs'] loop
      if p_entry ? k and jsonb_typeof(p_entry -> k) <> 'null' then
        if jsonb_typeof(p_entry -> k) <> 'number' then raise exception 'Zła wartość: %', k; end if;
        v := (p_entry ->> k)::numeric;
        hi := case k when 'protein' then 600 when 'kcal' then 10000 when 'steps' then 100000 when 'fat' then 600 when 'carbs' then 1500 else 15 end;
        if v < 0 or v > hi then raise exception 'Zła wartość: %', k; end if;
        e := e || jsonb_build_object(k, v);
      end if;
    end loop;
    -- zrzut ekranu z aplikacji do liczenia kalorii (np. Fitatu): tylko plik z folderu tego podopiecznego albo z pamięci przeglądarki
    if coalesce(p_entry ->> 'shot', '') <> '' then
      if length(p_entry ->> 'shot') > 300
         or not ((p_entry ->> 'shot') like 'sb:' || p_client_id || '/%' or (p_entry ->> 'shot') like 'idb:%')
         or (p_entry ->> 'shot') like '%..%' then raise exception 'Zły plik zrzutu'; end if;
      e := e || jsonb_build_object('shot', p_entry ->> 'shot');
    end if;
  end if;

  update clients
  set data = jsonb_set(data, array[p_kind],
        coalesce((select jsonb_agg(x order by ord) from (
          select x, ord from jsonb_array_elements(case when jsonb_typeof(data -> p_kind) = 'array' then data -> p_kind else '[]'::jsonb end)
            with ordinality t(x, ord)
          where x ->> key is distinct from keyval
          order by ord desc limit 399) s), '[]'::jsonb)
        || jsonb_build_array(e)),
      updated_at = now()
  where id = p_client_id;
end $$;
revoke all on function public.save_client_entry from public, anon;
grant execute on function public.save_client_entry to authenticated;
notify pgrst, 'reload schema';

-- 23. Rozmowa z mediami, komentarze do treningu i odpowiedź podopiecznego na wizytę. Można uruchomić ponownie.
--     a) Wiadomości głosowe zapisują się w koszyku „client-files” (sekcja 18) — dopuszczony typ audio/*.
--        Zdjęcia — też „client-files”, wideo — „set-videos” (sekcja 12); folder = id podopiecznego, te same reguły dostępu.
--     b) Wiadomość podopiecznego może mieć: kontekst treningu / ćwiczenia (ref) i do 4 załączników (media) — tylko pliki
--        z folderu tego podopiecznego. Sama wiadomość głosowa / zdjęcie bez tekstu dostaje opis („Wiadomość głosowa”)
--        z flagą textAuto — powiadomienie push do trenera (sekcja 20) działa bez zmian.
--     c) Wizyty: podopieczny nie zmienia kalendarza (sekcja 4), ale przez funkcję client_respond_appointment może
--        potwierdzić albo odwołać SWOJĄ zaplanowaną wizytę (z powodem). Zmienia się tylko status (odwołanie → 'cancel')
--        i pole reply {kind, at, reason, late}; late = odwołanie krócej niż 24 h przed wizytą. Trener dostaje push.
update storage.buckets set allowed_mime_types = array['image/*', 'application/pdf', 'audio/*'] where id = 'client-files';

create or replace function public.add_client_note(p_client_id text, p_note jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  txt text := left(coalesce(p_note ->> 'text', ''), 2000);
  r jsonb := p_note -> 'ref';
  ref jsonb;
  med jsonb := '[]'::jsonb;
  m jsonb;
  auto boolean := false;
begin
  perform set_config('fitowa.rpc', '1', true); -- zapis przez funkcję podopiecznego (patrz guard_client_owned)
  if not (is_trainer() or p_client_id in (select my_client_ids())) then raise exception 'Brak dostępu'; end if;
  -- załączniki: zdjęcie / wideo / głos, tylko pliki z folderu tego podopiecznego (albo z pamięci przeglądarki)
  if jsonb_typeof(p_note -> 'media') = 'array' then
    if jsonb_array_length(p_note -> 'media') > 4 then raise exception 'Najwyżej 4 załączniki'; end if;
    for m in select x from jsonb_array_elements(p_note -> 'media') x loop
      if jsonb_typeof(m) <> 'object' or coalesce(m ->> 'kind', '') not in ('image', 'video', 'audio') then raise exception 'Zły załącznik'; end if;
      if length(coalesce(m ->> 'ref', '')) > 300 or (m ->> 'ref') like '%..%'
         or not ((m ->> 'ref') like 'sb:' || p_client_id || '/%' or (m ->> 'ref') like 'idb:%') then raise exception 'Zły plik załącznika'; end if;
      med := med || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
        'kind', m ->> 'kind', 'ref', m ->> 'ref', 'mime', left(m ->> 'mime', 80),
        'dur', case when jsonb_typeof(m -> 'dur') = 'number' and (m ->> 'dur')::numeric between 0 and 3600 then round((m ->> 'dur')::numeric, 1) end)));
    end loop;
  end if;
  if length(trim(txt)) = 0 then
    if jsonb_array_length(med) = 0 then raise exception 'Pusta notatka'; end if;
    txt := case med -> 0 ->> 'kind' when 'audio' then 'Wiadomość głosowa' when 'video' then 'Nagranie wideo' else 'Zdjęcie' end;
    auto := true;
  end if;
  -- kontekst: trening / ćwiczenie
  if jsonb_typeof(r) = 'object' then
    ref := jsonb_strip_nulls(jsonb_build_object(
      'sessionId', left(r ->> 'sessionId', 40),
      'exIndex', case when jsonb_typeof(r -> 'exIndex') = 'number' and (r ->> 'exIndex')::numeric between 0 and 200 then (r ->> 'exIndex')::numeric::int end,
      'exName', left(r ->> 'exName', 120),
      'workout', left(r ->> 'workout', 120),
      'date', case when (r ->> 'date') ~ '^\d{4}-\d{2}-\d{2}$' then r ->> 'date' end));
    if ref = '{}'::jsonb then ref := null; end if;
  end if;
  update clients
  set data = jsonb_set(data, '{inbox}',
        coalesce((select jsonb_agg(n) from (select n from jsonb_array_elements(coalesce(data -> 'inbox', '[]'::jsonb)) n offset greatest(0, jsonb_array_length(coalesce(data -> 'inbox', '[]'::jsonb)) - 199)) t), '[]'::jsonb)
        || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
             'id', left(coalesce(p_note ->> 'id', md5(random()::text)), 40), 'at', now(), 'text', txt,
             'sessionId', left(coalesce(p_note ->> 'sessionId', ref ->> 'sessionId'), 40),
             'ref', ref,
             'media', case when jsonb_array_length(med) > 0 then med end,
             'textAuto', case when auto then true end)))),
      updated_at = now()
  where id = p_client_id;
end $$;
revoke all on function public.add_client_note from public, anon;
grant execute on function public.add_client_note to authenticated;

-- Odpowiedź podopiecznego na wizytę: p_kind = 'confirm' | 'cancel'. Zwraca zapisaną wizytę (data).
create or replace function public.client_respond_appointment(p_id text, p_kind text, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  a record;
  trainer boolean := is_trainer();
  start_at timestamptz;
  late boolean;
  why text := nullif(trim(left(coalesce(p_reason, ''), 300)), '');
  nd jsonb;
begin
  if p_kind not in ('confirm', 'cancel') then raise exception 'Nieznana odpowiedź'; end if;
  select id, client_id, data into a from appointments where id = p_id for update;
  if not found or not (trainer or a.client_id in (select my_client_ids())) then raise exception 'Brak dostępu'; end if;
  if coalesce(a.data ->> 'status', 'planned') <> 'planned' then raise exception 'Wizyta nie jest już zaplanowana'; end if;
  if (a.data ->> 'date') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Zła data wizyty'; end if;
  start_at := ((a.data ->> 'date') || ' ' || case when (a.data ->> 'time') ~ '^\d{1,2}:\d{2}$' then a.data ->> 'time' else '00:00' end)::timestamp
              at time zone 'Europe/Warsaw';
  if start_at + make_interval(mins => coalesce(case when jsonb_typeof(a.data -> 'duration') = 'number' then (a.data ->> 'duration')::numeric::int end, 60)) < now() then
    raise exception 'Wizyta już się odbyła';
  end if;
  late := p_kind = 'cancel' and start_at - now() < interval '24 hours';
  nd := a.data || jsonb_build_object('reply', jsonb_strip_nulls(jsonb_build_object(
          'kind', p_kind, 'at', to_jsonb(now()), 'reason', case when p_kind = 'cancel' then why end, 'late', case when late then true end)));
  if p_kind = 'cancel' then nd := nd || '{"status": "cancel"}'::jsonb; end if;
  update appointments set data = nd, updated_at = now() where id = p_id;
  if not trainer then
    perform push_send('trainer', a.client_id,
      case when p_kind = 'cancel' then (case when late then 'Późne odwołanie: ' else 'Odwołanie: ' end) else 'Potwierdzenie: ' end || push_first_name(a.client_id),
      push_dm(a.data ->> 'date') || ' ' || coalesce(a.data ->> 'time', '') || case when why is not null and p_kind = 'cancel' then ' — ' || why else '' end,
      '/app/?c=' || a.client_id || '&t=Przegląd', 'appt-reply-' || a.client_id);
  end if;
  return nd;
end $$;
revoke all on function public.client_respond_appointment from public, anon;
grant execute on function public.client_respond_appointment to authenticated;
notify pgrst, 'reload schema';

-- 24. RODO: zgody podopiecznego (dane o zdrowiu — art. 9, zdjęcia i nagrania) i prośba o usunięcie konta.
--     Lista clients.data.consents — zapis tylko przez save_consent i tylko przez SAMEGO podopiecznego
--     (trener nie zaznaczy zgody za niego); daty ustawia baza. Zapis profilu przez trenera jej nie nadpisze.
--     Współpraca zakończona (status „zakończony”): podopieczny dalej się loguje, czyta i pobiera swoją historię
--     (reguły odczytu nie zależą od statusu), ale nie zapisuje nowych treningów ani nie zmienia starych.
--     Uwaga: nie usuwaj e-maila z profilu zakończonego klienta — po e-mailu baza łączy konto z danymi.
--     Można uruchomić ponownie.
create or replace function public.save_consent(p_client_id text, p_kind text, p_entry jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  cid text := p_entry ->> 'id';
  turn_on boolean;
  old_e jsonb;
  ts text := to_jsonb(now()) #>> '{}';
begin
  if p_client_id is null or p_client_id not in (select my_client_ids()) then raise exception 'Brak dostępu'; end if;
  if p_kind is distinct from 'consents' then raise exception 'Nieznany rodzaj wpisu: %', p_kind; end if;
  if jsonb_typeof(p_entry) is distinct from 'object' or coalesce(cid, '') not in ('health', 'media', 'erasure')
     or jsonb_typeof(p_entry -> 'on') is distinct from 'boolean' then raise exception 'Nieprawidłowa zgoda'; end if;
  turn_on := (p_entry ->> 'on')::boolean;
  perform set_config('fitowa.rpc', '1', true); -- zapis przez funkcję podopiecznego (patrz guard_client_owned / guard_client_consents)
  select x into old_e from clients c,
    jsonb_array_elements(case when jsonb_typeof(c.data -> 'consents') = 'array' then c.data -> 'consents' else '[]'::jsonb end) x
  where c.id = p_client_id and x ->> 'id' = cid limit 1;
  if old_e is not null and (old_e ->> 'on') = turn_on::text then return; end if; -- bez zmiany — data zostaje
  update clients
  set data = jsonb_set(data, '{consents}',
        coalesce((select jsonb_agg(x) from jsonb_array_elements(case when jsonb_typeof(data -> 'consents') = 'array' then data -> 'consents' else '[]'::jsonb end) x
                  where x ->> 'id' is distinct from cid), '[]'::jsonb)
        || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
             'id', cid, 'on', turn_on, 'at', ts,
             'givenAt', case when turn_on then ts else old_e ->> 'givenAt' end,
             'withdrawnAt', case when turn_on then old_e ->> 'withdrawnAt' else ts end,
             'v', case when jsonb_typeof(p_entry -> 'v') = 'number' then least(greatest((p_entry ->> 'v')::numeric, 0), 1000)::int end,
             -- historia zmian (dowód zgody, art. 7 ust. 1) — 20 ostatnich
             'log', coalesce((select jsonb_agg(l order by ord) from (
                      select l, ord from jsonb_array_elements(case when jsonb_typeof(old_e -> 'log') = 'array' then old_e -> 'log' else '[]'::jsonb end)
                        with ordinality h(l, ord) order by ord desc limit 19) s), '[]'::jsonb)
                    || jsonb_build_array(jsonb_build_object('on', turn_on, 'at', ts)))))),
      updated_at = now()
  where id = p_client_id;
end $$;
revoke all on function public.save_consent from public, anon;
grant execute on function public.save_consent to authenticated;

-- Strażnik zgód: zapis profilu (trener, import) nie zmienia listy zgód — zostaje wersja z bazy.
create or replace function public.guard_client_consents() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('fitowa.rpc', true), '') = '1' then return new; end if;
  new.data := (new.data - 'consents') || case when old.data ? 'consents' then jsonb_build_object('consents', old.data -> 'consents') else '{}'::jsonb end;
  return new;
end $$;
drop trigger if exists guard_client_consents on public.clients;
create trigger guard_client_consents before update on public.clients
  for each row execute function public.guard_client_consents();

-- Współpraca zakończona: konto podopiecznego tylko do odczytu (bez nowych treningów i poprawek starych).
create or replace function public.guard_session_archived() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if is_trainer() then return new; end if;
  if exists (select 1 from clients where id = new.client_id and data ->> 'status' = 'zakończony') then
    raise exception 'Współpraca zakończona — nowe treningi są wyłączone';
  end if;
  return new;
end $$;
revoke all on function public.guard_session_archived from public, anon, authenticated;
drop trigger if exists guard_session_archived on public.sessions;
create trigger guard_session_archived before insert or update on public.sessions
  for each row execute function public.guard_session_archived();
notify pgrst, 'reload schema';

-- 26. Panel podopiecznego: nieobecności („Wypadam z planu”) i prywatne notatki do ćwiczeń. Można uruchomić ponownie.
--     a) save_client_entry (wersja z sekcji 22) przyjmuje też rodzaje 'absences' (klucz id: od, do, powód, notatka)
--        i 'exNotes' (klucz id = znormalizowana nazwa ćwiczenia, tekst do 300 znaków). Zapisuje podopieczny
--        (albo trener). Zapis profilu przez trenera tych list nie nadpisze (strażnik guard_client_entries26).
--     b) Poranne przypomnienia push — „Masz dziś trening” (7:00, sekcja 20) i samopoczucie (8:00, sekcja 21) —
--        nie idą w dni objęte zgłoszoną nieobecnością. Trener dostaje wiadomość „Nieobecność: urlop 01.11–07.11”
--        (add_client_note) — push do trenera działa bez zmian (sekcja 20).
--     c) Ustawienie trenera „Powrót po przerwie” (clients.data.comeback = {days, pct}) i przerwanie treningu z bólem
--        (sessions.data.stoppedForPain) nie wymagają zmian w bazie.
create or replace function public.save_client_entry(p_client_id text, p_kind text, p_entry jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  trainer boolean := is_trainer();
  e jsonb;
  old_e jsonb;
  key text;
  keyval text;
  k text;
  v numeric;
  lo numeric;
  hi numeric;
begin
  perform set_config('fitowa.rpc', '1', true); -- zapis przez funkcję podopiecznego (patrz guard_client_owned)
  if not (trainer or p_client_id in (select my_client_ids())) then raise exception 'Brak dostępu'; end if;
  if jsonb_typeof(p_entry) is distinct from 'object' then raise exception 'Nieprawidłowy wpis'; end if;
  key := case p_kind when 'dayLog' then 'date' when 'weeklyReports' then 'id' when 'progressPhotos' then 'id'
                      when 'absences' then 'id' when 'exNotes' then 'id' end;
  if key is null then raise exception 'Nieznany rodzaj wpisu: %', p_kind; end if;
  keyval := p_entry ->> key;
  if key = 'id' and (coalesce(keyval, '') = '' or length(keyval) > 64) then raise exception 'Brak id wpisu'; end if;
  -- dotychczasowy wpis o tym samym kluczu (poprawka) — zostają z niego pola trenera
  select x into old_e from clients c,
    jsonb_array_elements(case when jsonb_typeof(c.data -> p_kind) = 'array' then c.data -> p_kind else '[]'::jsonb end) x
  where c.id = p_client_id and x ->> key = keyval limit 1;

  if p_kind = 'weeklyReports' then
    if coalesce(p_entry ->> 'week', '') !~ '^\d{4}-\d{2}-\d{2}$' or (p_entry ->> 'week')::date > current_date + 7
       or (p_entry ->> 'week')::date < date '2000-01-01' then raise exception 'Zły tydzień'; end if;
    e := jsonb_build_object('id', keyval, 'week', p_entry ->> 'week', 'at', coalesce(old_e -> 'at', to_jsonb(now())));
    foreach k in array array['sleep', 'stress', 'energy', 'adherence', 'weight', 'steps'] loop
      if p_entry ? k and jsonb_typeof(p_entry -> k) <> 'null' then
        if jsonb_typeof(p_entry -> k) <> 'number' then raise exception 'Zła wartość: %', k; end if;
        v := (p_entry ->> k)::numeric;
        lo := case k when 'weight' then 20 when 'steps' then 0 else 1 end;
        hi := case k when 'weight' then 400 when 'steps' then 100000 else 5 end;
        if v < lo or v > hi then raise exception 'Zła wartość: %', k; end if;
        e := e || jsonb_build_object(k, v);
      end if;
    end loop;
    if length(coalesce(p_entry ->> 'comment', '')) > 2000 then raise exception 'Komentarz za długi (najwyżej 2000 znaków)'; end if;
    if length(trim(coalesce(p_entry ->> 'comment', ''))) > 0 then e := e || jsonb_build_object('comment', p_entry ->> 'comment'); end if;
    if jsonb_typeof(p_entry -> 'photoIds') = 'array' then
      if jsonb_array_length(p_entry -> 'photoIds') > 3 then raise exception 'Najwyżej 3 zdjęcia w raporcie'; end if;
      e := e || jsonb_build_object('photoIds', coalesce((select jsonb_agg(left(x #>> '{}', 64)) from jsonb_array_elements(p_entry -> 'photoIds') x
                                                         where jsonb_typeof(x) = 'string'), '[]'::jsonb));
    end if;
    -- pola trenera: trener ustawia je sam, podopieczny ich nie zmienia (zostają z poprzedniej wersji raportu)
    e := e || jsonb_strip_nulls(jsonb_build_object(
      'seenAt', case when trainer then left(p_entry ->> 'seenAt', 40) else old_e ->> 'seenAt' end,
      'coachNote', case when trainer then left(p_entry ->> 'coachNote', 2000) else old_e ->> 'coachNote' end));

  elsif p_kind = 'progressPhotos' then
    if coalesce(p_entry ->> 'date', '') !~ '^\d{4}-\d{2}-\d{2}$' or (p_entry ->> 'date')::date > current_date + 1 then raise exception 'Zła data'; end if;
    -- tylko plik z folderu tego podopiecznego w magazynie albo z pamięci przeglądarki
    if length(coalesce(p_entry ->> 'ref', '')) > 300
       or not ((p_entry ->> 'ref') like 'sb:' || p_client_id || '/%' or (p_entry ->> 'ref') like 'idb:%')
       or (p_entry ->> 'ref') like '%..%' then raise exception 'Zły plik zdjęcia'; end if;
    if coalesce(p_entry ->> 'pose', '') not in ('przód', 'bok', 'tył', 'inne') then raise exception 'Zła poza'; end if;
    e := jsonb_build_object('id', keyval, 'date', p_entry ->> 'date', 'ref', p_entry ->> 'ref', 'pose', p_entry ->> 'pose',
                            'at', coalesce(old_e -> 'at', to_jsonb(now())));
    if (case when trainer then (p_entry ->> 'hidden') else (old_e ->> 'hidden') end) = 'true' then
      e := e || '{"hidden": true}'::jsonb;
    end if;

  elsif p_kind = 'absences' then
    -- nieobecność: od–do (włącznie), powód, notatka; to < from = odwołana („Wracam wcześniej” w dniu startu)
    if coalesce(p_entry ->> 'from', '') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(p_entry ->> 'to', '') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Zła data'; end if;
    if (p_entry ->> 'from')::date < current_date - 400 or (p_entry ->> 'from')::date > current_date + 400 then raise exception 'Zła data'; end if;
    if (p_entry ->> 'to')::date < (p_entry ->> 'from')::date - 1 or (p_entry ->> 'to')::date > (p_entry ->> 'from')::date + 366 then raise exception 'Zły zakres dat'; end if;
    if coalesce(p_entry ->> 'reason', '') not in ('urlop', 'choroba', 'kontuzja', 'inne') then raise exception 'Zły powód'; end if;
    e := jsonb_build_object('id', keyval, 'from', p_entry ->> 'from', 'to', p_entry ->> 'to', 'reason', p_entry ->> 'reason',
                            'at', coalesce(old_e -> 'at', to_jsonb(now())));
    if length(trim(coalesce(p_entry ->> 'note', ''))) > 0 then e := e || jsonb_build_object('note', left(trim(p_entry ->> 'note'), 500)); end if;

  elsif p_kind = 'exNotes' then
    -- prywatna notatka do ćwiczenia: klucz = znormalizowana nazwa (id), pusty tekst = usunięta
    if keyval !~ '^[a-z0-9 ]+$' then raise exception 'Zły klucz notatki'; end if;
    e := jsonb_build_object('id', keyval, 'name', left(coalesce(p_entry ->> 'name', keyval), 120),
                            'text', left(trim(coalesce(p_entry ->> 'text', '')), 300), 'at', to_jsonb(now()));

  else -- dayLog: jeden wpis na dzień
    if coalesce(keyval, '') !~ '^\d{4}-\d{2}-\d{2}$' or keyval::date > current_date + 1 then raise exception 'Zła data'; end if;
    e := jsonb_build_object('date', keyval);
    foreach k in array array['protein', 'kcal', 'steps', 'water', 'fat', 'carbs'] loop
      if p_entry ? k and jsonb_typeof(p_entry -> k) <> 'null' then
        if jsonb_typeof(p_entry -> k) <> 'number' then raise exception 'Zła wartość: %', k; end if;
        v := (p_entry ->> k)::numeric;
        hi := case k when 'protein' then 600 when 'kcal' then 10000 when 'steps' then 100000 when 'fat' then 600 when 'carbs' then 1500 else 15 end;
        if v < 0 or v > hi then raise exception 'Zła wartość: %', k; end if;
        e := e || jsonb_build_object(k, v);
      end if;
    end loop;
    -- zrzut ekranu z aplikacji do liczenia kalorii (np. Fitatu): tylko plik z folderu tego podopiecznego albo z pamięci przeglądarki
    if coalesce(p_entry ->> 'shot', '') <> '' then
      if length(p_entry ->> 'shot') > 300
         or not ((p_entry ->> 'shot') like 'sb:' || p_client_id || '/%' or (p_entry ->> 'shot') like 'idb:%')
         or (p_entry ->> 'shot') like '%..%' then raise exception 'Zły plik zrzutu'; end if;
      e := e || jsonb_build_object('shot', p_entry ->> 'shot');
    end if;
  end if;

  update clients
  set data = jsonb_set(data, array[p_kind],
        coalesce((select jsonb_agg(x order by ord) from (
          select x, ord from jsonb_array_elements(case when jsonb_typeof(data -> p_kind) = 'array' then data -> p_kind else '[]'::jsonb end)
            with ordinality t(x, ord)
          where x ->> key is distinct from keyval
          order by ord desc limit 399) s), '[]'::jsonb)
        || jsonb_build_array(e)),
      updated_at = now()
  where id = p_client_id;
end $$;

revoke all on function public.save_client_entry from public, anon;
grant execute on function public.save_client_entry to authenticated;

-- Strażnik: nieobecności i notatki do ćwiczeń zmienia tylko save_client_entry — zapis profilu (trener, import) ich nie zmienia.
create or replace function public.guard_client_entries26() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('fitowa.rpc', true), '') = '1' then return new; end if;
  new.data := (new.data - 'absences' - 'exNotes')
    || case when old.data ? 'absences' then jsonb_build_object('absences', old.data -> 'absences') else '{}'::jsonb end
    || case when old.data ? 'exNotes' then jsonb_build_object('exNotes', old.data -> 'exNotes') else '{}'::jsonb end;
  return new;
end $$;
drop trigger if exists guard_client_entries26 on public.clients;
create trigger guard_client_entries26 before update on public.clients
  for each row execute function public.guard_client_entries26();

-- Czy podopieczny zgłosił nieobecność obejmującą dzień d (lista clients.data.absences; to < from = odwołana).
create or replace function public.client_absent(p_data jsonb, d date) returns boolean
language sql immutable as $$
  select exists (
    select 1 from jsonb_array_elements(case when jsonb_typeof(p_data -> 'absences') = 'array' then p_data -> 'absences' else '[]'::jsonb end) a
    where (a ->> 'from') ~ '^\d{4}-\d{2}-\d{2}$' and (a ->> 'to') ~ '^\d{4}-\d{2}-\d{2}$'
      and (a ->> 'from')::date <= d and d <= (a ->> 'to')::date);
$$;

-- Poranne przypomnienia (sekcje 20 i 21) — bez dni objętych nieobecnością.
create or replace function public.push_daily_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; today date := (now() at time zone 'Europe/Warsaw')::date;
begin
  for r in
    select c.id,
      (select min(a.data ->> 'time') from appointments a where a.client_id = c.id and a.data ->> 'date' = today::text and a.data ->> 'status' = 'planned' and coalesce(a.data ->> 'kind', '') = '') appt_time,
      -- wizyta inna niż trening (konsultacja, masaż, własne): osobny tekst przypomnienia
      (select (a.data ->> 'kind') || ' o ' || coalesce(a.data ->> 'time', '') from appointments a where a.client_id = c.id and a.data ->> 'date' = today::text and a.data ->> 'status' = 'planned' and coalesce(a.data ->> 'kind', '') <> '' order by a.data ->> 'time' limit 1) other_visit,
      (select k ->> 'name' from plans p,
              jsonb_array_elements(case when jsonb_typeof(p.data -> 'weeks') = 'array' then p.data -> 'weeks' else '[]'::jsonb end) with ordinality wk(w, wi),
              jsonb_array_elements(case when jsonb_typeof(w -> 'workouts') = 'array' then w -> 'workouts' else '[]'::jsonb end) k
        where p.client_id = c.id
          and (k ->> 'date' = today::text
               or ((p.data ->> 'active') = 'true' and coalesce(p.data ->> 'extra', '') <> 'true' and (p.data ->> 'startDate') ~ '^\d{4}-\d{2}-\d{2}$'
                   and (k ->> 'day') ~ '^[1-7]$'
                   and date_trunc('week', (p.data ->> 'startDate')::date)::date + ((wi - 1) * 7 + (k ->> 'day')::int - 1)::int = today))
        limit 1) wo_name
    from clients c
    where coalesce(c.data ->> 'status', 'aktywny') = 'aktywny'
      and exists (select 1 from push_subscriptions s where s.role = 'client' and s.client_id = c.id)
      and not exists (select 1 from sessions s where s.client_id = c.id and s.data ->> 'date' = today::text)
      and not client_absent(c.data, today)
  loop
    continue when r.appt_time is null and r.wo_name is null and r.other_visit is null;
    if r.appt_time is null and r.wo_name is null then
      perform push_send('client', r.id, 'Masz dziś wizytę', r.other_visit, '/app/', 'daily', 'daily-' || today);
    else
      perform push_send('client', r.id, 'Masz dziś trening',
        case when r.appt_time is not null then 'Wizyta o ' || r.appt_time else r.wo_name end
          || case when r.other_visit is not null then '. Także: ' || r.other_visit else '' end, '/app/', 'daily', 'daily-' || today);
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.push_daily_reminders from public, anon, authenticated;

create or replace function public.push_checkin_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; today date := (now() at time zone 'Europe/Warsaw')::date;
begin
  for r in
    select c.id from clients c
    where coalesce(c.data ->> 'status', 'aktywny') = 'aktywny'
      and exists (select 1 from push_subscriptions s where s.role = 'client' and s.client_id = c.id)
      and not client_absent(c.data, today)
      and not exists (
        select 1 from jsonb_array_elements(case when jsonb_typeof(c.data -> 'checkins') = 'array' then c.data -> 'checkins' else '[]'::jsonb end) ci
        where ci ->> 'date' = today::text)
  loop
    perform push_send('client', r.id, 'Jak się dziś czujesz?', 'Zaznacz sen, energię, mięśnie, stres i nastrój — 10 sekund.', '/app/', 'checkin', 'checkin-' || today);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.push_checkin_reminders from public, anon, authenticated;
notify pgrst, 'reload schema';

-- 25. Automatyczne wiadomości od trenera (Ustawienia → „Automatyczne wiadomości”). Można uruchomić ponownie.
--     Trener raz zatwierdza treść reguły (włącza ją), potem baza sama wysyła wiadomość jako zwykłą odpowiedź
--     trenera (clients.data.replies, z polem auto) + powiadomienie push do podopiecznego.
--     Reguły: pierwszy trening, X dni bez treningu, nowy rekord, ≤ N treningów w pakiecie, urodziny, N-ty trening.
--     Sprawdzanie raz dziennie o 9:00 czasu polskiego (pg_cron, zadanie „fitowa-auto-messages”) — także dla
--     zdarzeń z treningu (pierwszy trening, rekord, N-ty trening): wiadomość idzie rano po treningu, nie w trakcie.
--     Każde zdarzenie (podopieczny + reguła + klucz) najwyżej raz; najwyżej jedna automatyczna wiadomość dziennie
--     na podopiecznego. Tylko podopieczni z e-mailem (kontem); „zakończony” — nic, „pauza” — tylko urodziny.
--     Logika jak w aplikacji: src/lib/autoMessages.ts. Bez pg_cron reguły się zapisują, ale nic nie wychodzi
--     (Database → Extensions → pg_cron, potem uruchom tę sekcję ponownie); bez pg_net — wiadomości tak, push nie.
create table if not exists public.auto_message_rules (
  id text primary key default 'rules' check (id = 'rules'),
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.auto_message_rules enable row level security;
drop policy if exists trainer_all on public.auto_message_rules;
create policy trainer_all on public.auto_message_rules for all to authenticated using (public.is_trainer()) with check (public.is_trainer());
revoke all on public.auto_message_rules from anon, authenticated;
grant select, insert, update on public.auto_message_rules to authenticated;

-- dziennik wysłanych (deduplikacja + „Ostatnio wysłane” w aplikacji trenera)
create table if not exists public.auto_message_log (
  id bigint generated always as identity primary key,
  client_id text not null,
  kind text not null,
  key text not null,
  text text,
  reply_id text,
  at timestamptz not null default now(),
  unique (client_id, kind, key)
);
create index if not exists auto_message_log_at_idx on public.auto_message_log (at desc);
alter table public.auto_message_log enable row level security;
drop policy if exists trainer_read on public.auto_message_log;
create policy trainer_read on public.auto_message_log for select to authenticated using (public.is_trainer());
revoke all on public.auto_message_log from anon, authenticated;
grant select on public.auto_message_log to authenticated;

-- Liczba z pola (jak num() w aplikacji): 100, „102,5”, „100 kg”, „1 500”.
create or replace function public.auto_num(v jsonb) returns numeric
language plpgsql immutable as $$
declare t text; m text;
begin
  if v is null then return null; end if;
  if jsonb_typeof(v) = 'number' then return (v #>> '{}')::numeric; end if;
  if jsonb_typeof(v) <> 'string' then return null; end if;
  t := regexp_replace(v #>> '{}', '[\s  ]', '', 'g');
  if t ~ '^-?\d{1,3}(\.\d{3})+(,\d+)?$' then t := replace(t, '.', ''); end if;
  t := replace(t, ',', '.');
  m := substring(t from '^([-+]?(?:\d+\.?\d*|\.\d+))');
  return m::numeric;
exception when others then return null;
end $$;

-- Pierwsza liczba z zapisu powtórzeń („8–10” → 8).
create or replace function public.auto_reps(v jsonb) returns numeric
language sql immutable as $$
  select public.auto_num(to_jsonb(substring(coalesce(v #>> '{}', '') from '(\d+(?:[.,]\d+)?)')));
$$;

-- e1RM wg Epleya z RIR = 10 − RPE (jak e1rmRPE w lib/strength.ts).
create or replace function public.auto_e1(p_load jsonb, p_reps jsonb, p_rpe jsonb) returns numeric
language plpgsql immutable as $$
declare l numeric := auto_num(p_load); r numeric := auto_reps(p_reps); rpe numeric := auto_num(p_rpe); rir numeric;
begin
  if l is null or l = 0 or r is null or r = 0 then return null; end if;
  rir := case when rpe is null then 0 else greatest(0, 10 - rpe) end;
  if r + rir > 15 then return null; end if;
  return case when r + rir = 1 then l else l * (1 + (r + rir) / 30) end;
end $$;

-- Najlepszy e1RM ćwiczenia w treningu + seria do pokazania (jak exerciseE1 / bestSet).
create or replace function public.auto_ex(e jsonb) returns jsonb
language plpgsql immutable as $$
declare sets jsonb := case when jsonb_typeof(e -> 'setsLog') = 'array' then e -> 'setsLog' else '[]'::jsonb end; v numeric; b record;
begin
  if jsonb_array_length(sets) = 0 then
    if coalesce(e ->> 'reps', '') like '%+%' then return null; end if;
    v := auto_e1(e -> 'load', e -> 'reps', e -> 'rpe');
    return case when v is null then null else jsonb_build_object('e1', v, 'load', auto_num(e -> 'load'), 'reps', auto_reps(e -> 'reps')) end;
  end if;
  select max(auto_e1(s -> 'load', s -> 'reps', s -> 'rpe')) into v
  from jsonb_array_elements(sets) s
  where jsonb_typeof(s) = 'object' and coalesce(s ->> 'warmup', '') <> 'true' and coalesce(s ->> 'done', '') <> 'false'
    and coalesce(s ->> 'complex', '') = '' and coalesce(s ->> 'unit', '') = '';
  if v is null then return null; end if;
  select auto_num(s -> 'load') l, auto_reps(s -> 'reps') r into b
  from jsonb_array_elements(sets) with ordinality t(s, ord)
  where jsonb_typeof(s) = 'object' and coalesce(s ->> 'warmup', '') <> 'true'
  order by coalesce(auto_e1(s -> 'load', s -> 'reps', s -> 'rpe'), 0) desc, ord limit 1;
  return jsonb_build_object('e1', v, 'load', b.l, 'reps', b.r);
end $$;

create or replace function public.auto_fmt(n numeric) returns text
language plpgsql immutable as $$
declare t text := round(n, 2)::text;
begin
  if position('.' in t) > 0 then t := rtrim(rtrim(t, '0'), '.'); end if;
  return replace(t, '.', ',');
end $$;

create or replace function public.auto_treningi(n int) returns text
language sql immutable as $$
  select n || ' ' || case when n = 1 then 'trening'
                          when n % 10 between 2 and 4 and (n % 100 < 12 or n % 100 > 14) then 'treningi'
                          else 'treningów' end;
$$;

-- Wstawia pola {imię}, {dni}, {ćwiczenie}, {wynik}, {zostało}, {liczba} (także bez polskich znaków).
create or replace function public.auto_fill(tpl text, vars jsonb) returns text
language plpgsql immutable as $$
declare t text := coalesce(tpl, ''); f record;
begin
  for f in select * from (values ('imię', 'imi[eę]'), ('dni', 'dni'), ('ćwiczenie', '[cć]wiczenie'), ('wynik', 'wynik'),
                                 ('zostało', 'zosta[lł]o'), ('liczba', 'liczba')) x(k, re) loop
    if vars ? f.k then
      t := regexp_replace(t, '\{\s*' || f.re || '\s*\}', replace(vars ->> f.k, '\', '\\'), 'gi');
    end if;
  end loop;
  return trim(t);
end $$;

-- Wysyłka jednej wiadomości (raz na podopiecznego + regułę + klucz): odpowiedź trenera + push.
create or replace function public.auto_message_deliver(p_client_id text, p_kind text, p_key text, p_text text) returns boolean
language plpgsql security definer set search_path = public as $$
declare lid bigint; rid text := 'auto-' || p_kind || '-' || substr(md5(p_client_id || '|' || p_kind || '|' || p_key), 1, 12);
begin
  if length(trim(coalesce(p_text, ''))) = 0 then return false; end if;
  insert into auto_message_log (client_id, kind, key, text, reply_id) values (p_client_id, p_kind, p_key, left(p_text, 2000), rid)
  on conflict (client_id, kind, key) do nothing returning id into lid;
  if lid is null then return false; end if;
  perform set_config('fitowa.rpc', '1', true); -- zapis z bazy: strażnicy profilu przepuszczają
  update clients
  set data = jsonb_set(data, '{replies}',
        coalesce((select jsonb_agg(x order by ord) from (
          select x, ord from jsonb_array_elements(case when jsonb_typeof(data -> 'replies') = 'array' then data -> 'replies' else '[]'::jsonb end)
            with ordinality t(x, ord) order by ord desc limit 199) s), '[]'::jsonb)
        || jsonb_build_array(jsonb_build_object('id', rid, 'at', to_jsonb(now()), 'text', left(p_text, 2000), 'auto', p_kind)))
        -- znacznik wersji: zapis profilu z nieaktualnej kopii (aplikacja otwarta przed wysyłką) nie skasuje wiadomości
        || jsonb_build_object('autoMsgRev', rid),
      updated_at = now()
  where id = p_client_id;
  -- trener uruchamia ręcznie → push wysyła wyzwalacz push_clients (sekcja 20); z harmonogramu — tutaj
  if not is_trainer() then
    perform push_send('client', p_client_id, 'Wiadomość od trenera', p_text, '/app/', 'reply');
  end if;
  return true;
end $$;
revoke all on function public.auto_message_deliver from public, anon, authenticated;

-- Sprawdzenie wszystkich reguł; zwraca liczbę wysłanych wiadomości.
create or replace function public.auto_messages_run() returns int
language plpgsql security definer set search_path = public as $$
declare
  today date := (now() at time zone 'Europe/Warsaw')::date;
  win date := today - 2;
  rules jsonb;
  c record; s record; e jsonb; ex jsonb;
  cand jsonb; x jsonb;
  nm text; paused boolean; n int; first_date date; last_date date; d int; xd int; m int; mdate date;
  best jsonb; v numeric; b numeric; rec_day date; rec_sid text; rec_name text; rec_gain numeric; rec_load numeric; rec_reps numeric; rec_e1 numeric;
  pk_total numeric; pk_used int; pk_left int; pk_id text;
  sent int := 0;
  on_ text[];
begin
  select r.data -> 'rules' into rules from auto_message_rules r where r.id = 'rules';
  if rules is null then return 0; end if;
  select coalesce(array_agg(k), '{}') into on_ from jsonb_object_keys(rules) k
  where (rules -> k ->> 'on') = 'true' and length(trim(coalesce(rules -> k ->> 'text', ''))) > 0;
  if cardinality(on_) = 0 then return 0; end if;

  for c in
    select cl.id, cl.data from clients cl
    where coalesce(cl.data ->> 'status', 'aktywny') <> 'zakończony'
      and length(trim(coalesce(cl.email, cl.data ->> 'email', ''))) > 0
      -- najwyżej jedna automatyczna wiadomość dziennie
      and not exists (select 1 from auto_message_log l where l.client_id = cl.id and (l.at at time zone 'Europe/Warsaw')::date = today)
  loop
   begin -- błąd u jednego podopiecznego nie zatrzymuje pozostałych
    nm := coalesce(nullif(split_part(trim(c.data ->> 'name'), ' ', 1), ''), 'Cześć');
    paused := (c.data ->> 'status') = 'pauza';
    cand := '[]'::jsonb; -- w kolejności: urodziny, pierwszy, N-ty, rekord, pakiet, przerwa

    -- (e) urodziny
    if 'birthday' = any (on_) and (c.data ->> 'dob') ~ '^\d{4}-\d{2}-\d{2}'
       and (substr(c.data ->> 'dob', 6, 5) = to_char(today, 'MM-DD')
            or (substr(c.data ->> 'dob', 6, 5) = '02-29' and to_char(today, 'MM-DD') = '02-28'
                and extract(day from (date_trunc('year', today) + interval '1 month 28 days')::date) <> 29)) then
      cand := cand || jsonb_build_array(jsonb_build_object('kind', 'birthday', 'key', extract(year from today)::text, 'vars', '{}'::jsonb));
    end if;

    if not paused then
      select count(*), min((data ->> 'date')::date), max((data ->> 'date')::date) into n, first_date, last_date
      from sessions where client_id = c.id and (data ->> 'date') ~ '^\d{4}-\d{2}-\d{2}$' and (data ->> 'date')::date <= today;

      -- (a) pierwszy trening
      if 'first' = any (on_) and n >= 1 and first_date >= win then
        cand := cand || jsonb_build_array(jsonb_build_object('kind', 'first', 'key', 'first', 'vars', '{}'::jsonb));
      end if;

      -- (f) N-ty trening (największy próg, którego trening wypadł w ostatnich 2 dniach)
      if 'milestone' = any (on_) and n >= 2 then
        for m in select y::int from jsonb_array_elements_text(case when jsonb_typeof(rules #> '{milestone,counts}') = 'array' then rules #> '{milestone,counts}' else '[10,25,50,100]'::jsonb end) y
                 where y ~ '^\d{1,4}$' and y::int between 2 and 1000 order by y::int desc loop
          continue when n < m;
          select (data ->> 'date')::date into mdate from sessions
          where client_id = c.id and (data ->> 'date') ~ '^\d{4}-\d{2}-\d{2}$' and (data ->> 'date')::date <= today
          order by data ->> 'date', coalesce(data ->> 'createdAt', ''), id offset m - 1 limit 1;
          if mdate >= win then
            cand := cand || jsonb_build_array(jsonb_build_object('kind', 'milestone', 'key', m::text, 'vars', jsonb_build_object('liczba', m)));
            exit;
          end if;
        end loop;
      end if;

      -- (c) rekord: e1RM wyższy o > 0,05 kg niż najlepszy wcześniejszy; najnowszy trening z ostatnich 2 dni
      if 'record' = any (on_) and n >= 2
         and not exists (select 1 from auto_message_log l where l.client_id = c.id and l.kind = 'record' and l.at > now() - interval '2 days') then
        best := '{}'::jsonb; rec_day := null; rec_gain := null;
        for s in select id, data from sessions
                 where client_id = c.id and (data ->> 'date') ~ '^\d{4}-\d{2}-\d{2}$' and (data ->> 'date')::date <= today
                 order by data ->> 'date', coalesce(data ->> 'createdAt', ''), id loop
          for e in select y from jsonb_array_elements(case when jsonb_typeof(s.data -> 'exercises') = 'array' then s.data -> 'exercises' else '[]'::jsonb end) y loop
            continue when jsonb_typeof(e -> 'name') is distinct from 'string';
            ex := auto_ex(e);
            continue when ex is null;
            v := (ex ->> 'e1')::numeric;
            b := (best ->> (e ->> 'name'))::numeric;
            if b is not null and v > b + 0.05 and (s.data ->> 'date')::date >= win
               and (rec_day is null or (s.data ->> 'date')::date > rec_day or ((s.data ->> 'date')::date = rec_day and v - b > rec_gain)) then
              rec_day := (s.data ->> 'date')::date; rec_sid := s.id; rec_name := e ->> 'name'; rec_gain := v - b;
              rec_load := (ex ->> 'load')::numeric; rec_reps := (ex ->> 'reps')::numeric; rec_e1 := v;
            end if;
            if b is null or v > b then best := best || jsonb_build_object(e ->> 'name', v); end if;
          end loop;
        end loop;
        if rec_day is not null then
          cand := cand || jsonb_build_array(jsonb_build_object('kind', 'record', 'key', rec_sid, 'vars', jsonb_build_object(
            'ćwiczenie', rec_name,
            'wynik', case when coalesce(rec_load, 0) > 0
                          then auto_fmt(rec_load) || ' kg' || case when coalesce(rec_reps, 0) > 0 then ' × ' || floor(rec_reps)::int else '' end
                          else 'szac. 1RM ' || auto_fmt(round(rec_e1, 1)) || ' kg' end)));
        end if;
      end if;

      -- (d) pakiet: zostało od 1 do N treningów (raz na pakiet = ostatnią płatność „pakiet”)
      if 'package' = any (on_) and jsonb_typeof(c.data -> 'payments') = 'array' then
        select sum(coalesce(auto_num(p -> 'sessions'), 0)) into pk_total from jsonb_array_elements(c.data -> 'payments') p where p ->> 'type' = 'pakiet';
        if pk_total is not null then
          select coalesce(nullif(p ->> 'id', ''), p ->> 'date') into pk_id from jsonb_array_elements(c.data -> 'payments') with ordinality t(p, ord)
          where p ->> 'type' = 'pakiet' order by coalesce(p ->> 'date', '') desc, ord limit 1;
          select count(*) into pk_used from sessions where client_id = c.id and data ->> 'charge' = 'pakiet';
          pk_used := pk_used + case when jsonb_typeof(c.data -> 'noShowCharges') = 'array' then jsonb_array_length(c.data -> 'noShowCharges') else 0 end;
          pk_left := (pk_total - pk_used)::int;
          xd := coalesce(case when (rules #>> '{package,left}') ~ '^\d{1,2}$' then (rules #>> '{package,left}')::int end, 2);
          if pk_left between 1 and least(greatest(xd, 1), 10) and pk_id is not null then
            cand := cand || jsonb_build_array(jsonb_build_object('kind', 'package', 'key', pk_id, 'vars', jsonb_build_object('zostało', auto_treningi(pk_left))));
          end if;
        end if;
      end if;

      -- (b) X dni bez treningu (od X do X + 30 dni), bez zgłoszonej nieobecności w ostatnich X dniach
      --     (clients.data.absences z sekcji 26: od–do włącznie; to < from = odwołana)
      xd := coalesce(case when (rules #>> '{inactive,days}') ~ '^\d{1,3}$' then (rules #>> '{inactive,days}')::int end, 7);
      xd := least(greatest(xd, 3), 90);
      if 'inactive' = any (on_) and n >= 1
         and not exists (
           select 1 from jsonb_array_elements(case when jsonb_typeof(c.data -> 'absences') = 'array' then c.data -> 'absences' else '[]'::jsonb end) a
           where (a ->> 'from') ~ '^\d{4}-\d{2}-\d{2}$' and (a ->> 'to') ~ '^\d{4}-\d{2}-\d{2}$'
             and (a ->> 'to') >= (a ->> 'from') and (a ->> 'from')::date <= today and (a ->> 'to')::date >= today - xd + 1) then
        d := today - last_date;
        if d >= xd and d <= xd + 30 then
          cand := cand || jsonb_build_array(jsonb_build_object('kind', 'inactive', 'key', last_date::text, 'vars', jsonb_build_object('dni', d)));
        end if;
      end if;
    end if;

    -- pierwsza niewysłana (wg kolejności) — jedna na podopiecznego
    for x in select y from jsonb_array_elements(cand) y loop
      if not exists (select 1 from auto_message_log l where l.client_id = c.id and l.kind = x ->> 'kind' and l.key = x ->> 'key') then
        if auto_message_deliver(c.id, x ->> 'kind', x ->> 'key',
             auto_fill(rules -> (x ->> 'kind') ->> 'text', jsonb_build_object('imię', nm) || (x -> 'vars'))) then
          sent := sent + 1;
        end if;
        exit;
      end if;
    end loop;
   exception when others then
    raise warning 'auto_messages_run (%): %', c.id, sqlerrm;
   end;
  end loop;
  return sent;
end $$;
revoke all on function public.auto_messages_run from public, anon, authenticated;

-- Trener: „Sprawdź teraz” (bez czekania do 9:00).
create or replace function public.auto_messages_run_now() returns int
language plpgsql security definer set search_path = public as $$
begin
  if not is_trainer() then raise exception 'Brak dostępu'; end if;
  return auto_messages_run();
end $$;
revoke all on function public.auto_messages_run_now from public, anon;
grant execute on function public.auto_messages_run_now to authenticated;

-- Zapis profilu z nieaktualnej kopii (np. aplikacja trenera otwarta od wczoraj) nie kasuje automatycznych wiadomości:
-- gdy znacznik autoMsgRev się nie zgadza, brakujące odpowiedzi z polem auto wracają. Usunięcie wiadomości przez
-- trenera z aktualnej kopii (znacznik zgodny) działa normalnie.
create or replace function public.guard_client_auto_replies() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('fitowa.rpc', true), '') = '1' then return new; end if;
  if old.data ? 'autoMsgRev' and (new.data ->> 'autoMsgRev') is distinct from (old.data ->> 'autoMsgRev') then
    new.data := jsonb_set(new.data, '{replies}', coalesce((
        select jsonb_agg(x order by x ->> 'at') from (
          select x from jsonb_array_elements(case when jsonb_typeof(new.data -> 'replies') = 'array' then new.data -> 'replies' else '[]'::jsonb end) x
          union all
          select o from jsonb_array_elements(case when jsonb_typeof(old.data -> 'replies') = 'array' then old.data -> 'replies' else '[]'::jsonb end) o
          where o ? 'auto' and not exists (
            select 1 from jsonb_array_elements(case when jsonb_typeof(new.data -> 'replies') = 'array' then new.data -> 'replies' else '[]'::jsonb end) n
            where n ->> 'id' = o ->> 'id')) t), '[]'::jsonb))
      || jsonb_build_object('autoMsgRev', old.data -> 'autoMsgRev');
  end if;
  return new;
end $$;
drop trigger if exists guard_client_auto_replies on public.clients;
create trigger guard_client_auto_replies before update on public.clients
  for each row execute function public.guard_client_auto_replies();

-- Harmonogram (pg_cron, w UTC): 7:00 i 8:00 UTC = 9:00 w Polsce latem / zimą; funkcja działa tylko o 9:00 czasu polskiego.
-- Wyłączenie: select cron.unschedule('fitowa-auto-messages');
create or replace function public.auto_messages_tick() returns void
language plpgsql security definer set search_path = public as $$
begin
  if extract(hour from now() at time zone 'Europe/Warsaw') = 9 then perform auto_messages_run(); end if;
exception when others then
  raise warning 'auto_messages_tick: %', sqlerrm;
end $$;
revoke all on function public.auto_messages_tick from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('fitowa-auto-messages', '0 7,8 * * *', 'select public.auto_messages_tick()');
  else
    raise notice 'pg_cron nie jest włączone — automatyczne wiadomości nie wychodzą (Database → Extensions → pg_cron, potem uruchom sekcję 25 ponownie).';
  end if;
end $$;
notify pgrst, 'reload schema';

-- 27. Trening w toku u podopiecznego: znacznik „trenuje teraz u siebie” (athleteLive), żeby trener nie poprowadził
--     tego samego treningu drugi raz na swoim telefonie. Zapisuje tylko podopieczny przez funkcję; zapis profilu
--     przez trenera znacznika nie nadpisze. Można uruchomić ponownie.
create or replace function public.set_athlete_live(p_client_id text, p_mark jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (is_trainer() or p_client_id in (select my_client_ids())) then raise exception 'Brak dostępu'; end if;
  perform set_config('fitowa.rpc', '1', true);
  update clients
  set data = case
        when p_mark is null or jsonb_typeof(p_mark) <> 'object' then data - 'athleteLive'
        else jsonb_set(data, '{athleteLive}', jsonb_strip_nulls(jsonb_build_object(
               'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
               'name', left(coalesce(p_mark ->> 'name', 'Trening'), 120),
               'workoutId', left(p_mark ->> 'workoutId', 80))))
      end,
      updated_at = now()
  where id = p_client_id;
end $$;
revoke all on function public.set_athlete_live from public, anon;
grant execute on function public.set_athlete_live to authenticated;

create or replace function public.guard_client_athlete_live() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('fitowa.rpc', true), '') = '1' then return new; end if;
  new.data := (new.data - 'athleteLive') || case when old.data ? 'athleteLive' then jsonb_build_object('athleteLive', old.data -> 'athleteLive') else '{}'::jsonb end;
  return new;
end $$;
drop trigger if exists guard_client_athlete_live on public.clients;
create trigger guard_client_athlete_live before update on public.clients
  for each row execute function public.guard_client_athlete_live();
notify pgrst, 'reload schema';

-- ============================================================================================================
-- 30. Odczyt zrzutu z Fitatu przez AI (funkcja Edge „read-screenshot”, instrukcja: supabase/AI.md):
--     dzienny licznik odczytów na konto (domyślnie 20 dziennie, liczony w czasie polskim). Samo zdjęcie
--     nie trafia do bazy. Tabela bez dostępu z aplikacji — licznik zwiększa tylko funkcja ai_quota_take.
--     Można uruchomić ponownie.
-- ============================================================================================================
create table if not exists public.ai_usage (
  user_id uuid not null references auth.users on delete cascade,
  kind text not null default 'screenshot',
  day date not null,
  count int not null default 0,
  primary key (user_id, kind, day)
);
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from public, anon, authenticated;

-- Zwiększa licznik i zwraca liczbę odczytów dziś (z tym), albo -1 gdy limit już wyczerpany (licznik bez zmian).
create or replace function public.ai_quota_take(p_kind text default 'screenshot', p_limit int default 20) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_day date := (now() at time zone 'Europe/Warsaw')::date;
  v_kind text := left(coalesce(nullif(p_kind, ''), 'screenshot'), 30);
  v_limit int := least(greatest(coalesce(p_limit, 20), 1), 100);
  v_count int;
begin
  if auth.uid() is null or not (is_trainer() or exists (select 1 from my_client_ids())) then
    raise exception 'Brak dostępu';
  end if;
  insert into ai_usage (user_id, kind, day, count) values (auth.uid(), v_kind, v_day, 1)
  on conflict (user_id, kind, day) do update set count = ai_usage.count + 1
    where ai_usage.count < v_limit
  returning count into v_count;
  -- stare wpisy (ponad 60 dni) — sprzątanie przy okazji
  delete from ai_usage where user_id = auth.uid() and day < v_day - 60;
  return coalesce(v_count, -1);
end $$;
revoke all on function public.ai_quota_take(text, int) from public, anon;
grant execute on function public.ai_quota_take(text, int) to authenticated;
notify pgrst, 'reload schema';

-- 29. Profil trenera (Ustawienia → „Mój profil”) i tryb „trener na urlopie”. Można uruchomić ponownie.
--     a) Tabela trainer_profile: jeden wiersz (id = 'me', data jsonb). Zapis tylko trener, odczyt każdy zalogowany
--        (podopieczni widzą imię, zdjęcie, telefon, dane do przelewu, godziny odpowiedzi, urlop).
--     b) Zdjęcie trenera: koszyk „client-files”, folder „trainer/” — odczyt dla każdego zalogowanego.
--     c) Urlop (data.vacation {from, to, message}): gdy podopieczny napisze w czasie urlopu, add_client_note dopisuje
--        automatyczną odpowiedź trenera (replies, auto = 'vacation', id 'vac-<dzień>') — najwyżej raz dziennie na podopiecznego.
--     d) Automatyczne wiadomości (sekcja 25) w czasie urlopu nie wychodzą: warunek w auto_message_deliver
--        (jedyne miejsce wysyłki, używa go auto_messages_run) — zdarzenia sprzed urlopu nie są później „nadrabiane”.
create table if not exists public.trainer_profile (
  id text primary key default 'me' check (id = 'me'),
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  updated_at timestamptz not null default now()
);
alter table public.trainer_profile enable row level security;
drop policy if exists trainer_all on public.trainer_profile;
create policy trainer_all on public.trainer_profile for all to authenticated using (public.is_trainer()) with check (public.is_trainer());
drop policy if exists read_all on public.trainer_profile;
create policy read_all on public.trainer_profile for select to authenticated using (true);
revoke all on public.trainer_profile from anon, authenticated;
grant select, insert, update on public.trainer_profile to authenticated;

drop policy if exists client_files_trainer_profile_read on storage.objects;
create policy client_files_trainer_profile_read on storage.objects for select to authenticated
  using (bucket_id = 'client-files' and (storage.foldername(name))[1] = 'trainer');

-- Urlop dziś (czas polski)? Zwraca treść automatycznej odpowiedzi albo null.
create or replace function public.trainer_vacation_text(d date default (now() at time zone 'Europe/Warsaw')::date) returns text
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  select data -> 'vacation' into v from trainer_profile where id = 'me';
  if jsonb_typeof(v) <> 'object' or coalesce(v ->> 'from', '') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(v ->> 'to', '') !~ '^\d{4}-\d{2}-\d{2}$' then return null; end if;
  if d < (v ->> 'from')::date or d > (v ->> 'to')::date then return null; end if;
  return coalesce(nullif(left(trim(coalesce(v ->> 'message', '')), 500), ''),
    'Dzięki za wiadomość! Jestem na urlopie do ' || extract(day from (v ->> 'to')::date)::int || '.' || to_char((v ->> 'to')::date, 'MM') || ' — odpiszę po powrocie.');
end $$;
revoke all on function public.trainer_vacation_text from public, anon;
grant execute on function public.trainer_vacation_text to authenticated;

-- Automatyczna odpowiedź w czasie urlopu (raz dziennie na podopiecznego; to samo id co w aplikacji: lib/trainerProfile.ts).
create or replace function public.trainer_vacation_autoreply(p_client_id text) returns void
language plpgsql security definer set search_path = public as $$
declare
  today date := (now() at time zone 'Europe/Warsaw')::date;
  txt text := trainer_vacation_text(today);
  rid text := 'vac-' || to_char(today, 'YYYY-MM-DD');
begin
  if txt is null then return; end if;
  perform set_config('fitowa.rpc', '1', true);
  update clients
  set data = jsonb_set(data, '{replies}',
        coalesce((select jsonb_agg(x order by ord) from (
          select x, ord from jsonb_array_elements(case when jsonb_typeof(data -> 'replies') = 'array' then data -> 'replies' else '[]'::jsonb end)
            with ordinality t(x, ord) order by ord desc limit 199) s), '[]'::jsonb)
        || jsonb_build_array(jsonb_build_object('id', rid, 'at', to_jsonb(now()), 'text', txt, 'auto', 'vacation'))),
      updated_at = now()
  where id = p_client_id
    and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(data -> 'replies') = 'array' then data -> 'replies' else '[]'::jsonb end) r where r ->> 'id' = rid);
end $$;
revoke all on function public.trainer_vacation_autoreply from public, anon, authenticated;

-- add_client_note — treść z sekcji 23 + automatyczna odpowiedź w czasie urlopu (na końcu).
create or replace function public.add_client_note(p_client_id text, p_note jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  txt text := left(coalesce(p_note ->> 'text', ''), 2000);
  r jsonb := p_note -> 'ref';
  ref jsonb;
  med jsonb := '[]'::jsonb;
  m jsonb;
  auto boolean := false;
begin
  perform set_config('fitowa.rpc', '1', true); -- zapis przez funkcję podopiecznego (patrz guard_client_owned)
  if not (is_trainer() or p_client_id in (select my_client_ids())) then raise exception 'Brak dostępu'; end if;
  -- załączniki: zdjęcie / wideo / głos, tylko pliki z folderu tego podopiecznego (albo z pamięci przeglądarki)
  if jsonb_typeof(p_note -> 'media') = 'array' then
    if jsonb_array_length(p_note -> 'media') > 4 then raise exception 'Najwyżej 4 załączniki'; end if;
    for m in select x from jsonb_array_elements(p_note -> 'media') x loop
      if jsonb_typeof(m) <> 'object' or coalesce(m ->> 'kind', '') not in ('image', 'video', 'audio') then raise exception 'Zły załącznik'; end if;
      if length(coalesce(m ->> 'ref', '')) > 300 or (m ->> 'ref') like '%..%'
         or not ((m ->> 'ref') like 'sb:' || p_client_id || '/%' or (m ->> 'ref') like 'idb:%') then raise exception 'Zły plik załącznika'; end if;
      med := med || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
        'kind', m ->> 'kind', 'ref', m ->> 'ref', 'mime', left(m ->> 'mime', 80),
        'dur', case when jsonb_typeof(m -> 'dur') = 'number' and (m ->> 'dur')::numeric between 0 and 3600 then round((m ->> 'dur')::numeric, 1) end)));
    end loop;
  end if;
  if length(trim(txt)) = 0 then
    if jsonb_array_length(med) = 0 then raise exception 'Pusta notatka'; end if;
    txt := case med -> 0 ->> 'kind' when 'audio' then 'Wiadomość głosowa' when 'video' then 'Nagranie wideo' else 'Zdjęcie' end;
    auto := true;
  end if;
  -- kontekst: trening / ćwiczenie
  if jsonb_typeof(r) = 'object' then
    ref := jsonb_strip_nulls(jsonb_build_object(
      'sessionId', left(r ->> 'sessionId', 40),
      'exIndex', case when jsonb_typeof(r -> 'exIndex') = 'number' and (r ->> 'exIndex')::numeric between 0 and 200 then (r ->> 'exIndex')::numeric::int end,
      'exName', left(r ->> 'exName', 120),
      'workout', left(r ->> 'workout', 120),
      'date', case when (r ->> 'date') ~ '^\d{4}-\d{2}-\d{2}$' then r ->> 'date' end));
    if ref = '{}'::jsonb then ref := null; end if;
  end if;
  update clients
  set data = jsonb_set(data, '{inbox}',
        coalesce((select jsonb_agg(n) from (select n from jsonb_array_elements(coalesce(data -> 'inbox', '[]'::jsonb)) n offset greatest(0, jsonb_array_length(coalesce(data -> 'inbox', '[]'::jsonb)) - 199)) t), '[]'::jsonb)
        || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
             'id', left(coalesce(p_note ->> 'id', md5(random()::text)), 40), 'at', now(), 'text', txt,
             'sessionId', left(coalesce(p_note ->> 'sessionId', ref ->> 'sessionId'), 40),
             'ref', ref,
             'media', case when jsonb_array_length(med) > 0 then med end,
             'textAuto', case when auto then true end)))),
      updated_at = now()
  where id = p_client_id;
  -- sekcja 29: trener na urlopie — automatyczna odpowiedź (raz dziennie)
  if not is_trainer() then perform trainer_vacation_autoreply(p_client_id); end if;
end $$;

revoke all on function public.add_client_note from public, anon;
grant execute on function public.add_client_note to authenticated;

-- auto_message_deliver — treść z sekcji 25 + warunek urlopu.
create or replace function public.auto_message_deliver(p_client_id text, p_kind text, p_key text, p_text text) returns boolean
language plpgsql security definer set search_path = public as $$
declare lid bigint; rid text := 'auto-' || p_kind || '-' || substr(md5(p_client_id || '|' || p_kind || '|' || p_key), 1, 12);
begin
  if length(trim(coalesce(p_text, ''))) = 0 then return false; end if;
  -- sekcja 29: w czasie urlopu trenera automatyczne wiadomości nie wychodzą
  if trainer_vacation_text() is not null then return false; end if;
  insert into auto_message_log (client_id, kind, key, text, reply_id) values (p_client_id, p_kind, p_key, left(p_text, 2000), rid)
  on conflict (client_id, kind, key) do nothing returning id into lid;
  if lid is null then return false; end if;
  perform set_config('fitowa.rpc', '1', true); -- zapis z bazy: strażnicy profilu przepuszczają
  update clients
  set data = jsonb_set(data, '{replies}',
        coalesce((select jsonb_agg(x order by ord) from (
          select x, ord from jsonb_array_elements(case when jsonb_typeof(data -> 'replies') = 'array' then data -> 'replies' else '[]'::jsonb end)
            with ordinality t(x, ord) order by ord desc limit 199) s), '[]'::jsonb)
        || jsonb_build_array(jsonb_build_object('id', rid, 'at', to_jsonb(now()), 'text', left(p_text, 2000), 'auto', p_kind)))
        -- znacznik wersji: zapis profilu z nieaktualnej kopii (aplikacja otwarta przed wysyłką) nie skasuje wiadomości
        || jsonb_build_object('autoMsgRev', rid),
      updated_at = now()
  where id = p_client_id;
  -- trener uruchamia ręcznie → push wysyła wyzwalacz push_clients (sekcja 20); z harmonogramu — tutaj
  if not is_trainer() then
    perform push_send('client', p_client_id, 'Wiadomość od trenera', p_text, '/app/', 'reply');
  end if;
  return true;
end $$;
revoke all on function public.auto_message_deliver from public, anon, authenticated;
notify pgrst, 'reload schema';

-- 28. Zapowiedź tygodnia: w niedzielę ok. 19:00 (czas polski) powiadomienie push do podopiecznych z włączonymi
--     powiadomieniami: „Twój tydzień: pn B – góra ciała, śr A – siła, pt wizyta 17:00.” + zdanie trenera na tydzień
--     (trainer_profile.data.weeklyNote, sekcja 29). Jednostki: aktywny plan z dniem tygodnia (start planu + numer
--     tygodnia, jak w sekcji 20), treningi zadane na konkretny dzień i zaplanowane wizyty. Plan bez dni tygodnia →
--     „Masz N treningów w tym tygodniu” (N = treningi w tygodniu z profilu albo jednostki pierwszego tygodnia planu).
--     Bez powiadomienia: status „zakończony” / „pauza”, nieobecność podopiecznego (dziś albo w poniedziałek),
--     urlop trenera (dziś albo w poniedziałek), brak czegokolwiek na ten tydzień. Raz na tydzień (push_log).
--     Kliknięcie otwiera aplikację na Dziś z paskiem tygodnia (/app/?tydzien=1). Wymaga sekcji 20 (pg_net, pg_cron).
--     Można uruchomić ponownie. Wyłączenie: select cron.unschedule('fitowa-week-preview');
create or replace function public.week_preview_text(p_client_id text, p_mon date) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  items text;
  n int;
  per_week int;
  dows text[] := array['pn', 'wt', 'śr', 'czw', 'pt', 'sob', 'nd'];
begin
  with wk as (
    select p.data pd, w, wi
    from plans p,
         jsonb_array_elements(case when jsonb_typeof(p.data -> 'weeks') = 'array' then p.data -> 'weeks' else '[]'::jsonb end) with ordinality t(w, wi)
    where p.client_id = p_client_id and coalesce(p.data ->> 'template', '') <> 'true'
  ), wo as (
    select wk.pd, wk.wi, k
    from wk, jsonb_array_elements(case when jsonb_typeof(wk.w -> 'workouts') = 'array' then wk.w -> 'workouts' else '[]'::jsonb end) k
    where exists (select 1 from jsonb_array_elements(case when jsonb_typeof(k -> 'exercises') = 'array' then k -> 'exercises' else '[]'::jsonb end) e
                  where length(trim(coalesce(e ->> 'name', ''))) > 0)
  ), ev as (
    -- treningi zadane na dzień (data przy jednostce)
    select (k ->> 'date')::date d, 1 o, coalesce(nullif(trim(k ->> 'name'), ''), 'trening') nm
    from wo where (k ->> 'date') ~ '^\d{4}-\d{2}-\d{2}$'
    union all
    -- aktywny plan: dzień tygodnia jednostki
    select date_trunc('week', (pd ->> 'startDate')::date)::date + ((wi - 1) * 7 + (k ->> 'day')::int - 1)::int, 1,
           coalesce(nullif(trim(k ->> 'name'), ''), 'trening')
    from wo
    where (pd ->> 'active') = 'true' and coalesce(pd ->> 'extra', '') <> 'true' and coalesce(k ->> 'date', '') = ''
      and (pd ->> 'startDate') ~ '^\d{4}-\d{2}-\d{2}$' and (k ->> 'day') ~ '^[1-7]$'
    union all
    -- wizyty z trenerem
    select (a.data ->> 'date')::date, 0, coalesce(nullif(lower(trim(a.data ->> 'kind')), ''), 'wizyta') || ' ' || coalesce(a.data ->> 'time', '')
    from appointments a
    where a.client_id = p_client_id and a.data ->> 'status' = 'planned' and (a.data ->> 'date') ~ '^\d{4}-\d{2}-\d{2}$'
  )
  select string_agg(dows[extract(isodow from d)::int] || ' ' || trim(nm), ', ' order by d, o, nm), count(*)
  into items, n
  from ev where d between p_mon and p_mon + 6;
  if n > 0 then return 'Twój tydzień: ' || items || '.'; end if;

  -- plan bez dni tygodnia: sama liczba treningów
  select coalesce(nullif(c.data ->> 'daysPerWeek', '')::int, 0) into per_week from clients c
  where c.id = p_client_id and coalesce(c.data ->> 'daysPerWeek', '') ~ '^\d{1,2}$';
  if exists (select 1 from plans p where p.client_id = p_client_id and (p.data ->> 'active') = 'true' and coalesce(p.data ->> 'extra', '') <> 'true') then
    if coalesce(per_week, 0) = 0 then
      select count(*) into per_week
      from plans p, jsonb_array_elements(case when jsonb_typeof(p.data #> '{weeks,0,workouts}') = 'array' then p.data #> '{weeks,0,workouts}' else '[]'::jsonb end) k
      where p.client_id = p_client_id and (p.data ->> 'active') = 'true' and coalesce(p.data ->> 'extra', '') <> 'true';
    end if;
    if per_week > 0 then
      return 'Masz ' || per_week || ' ' || case when per_week = 1 then 'trening'
        when per_week % 10 between 2 and 4 and per_week % 100 not between 12 and 14 then 'treningi' else 'treningów' end || ' w tym tygodniu.';
    end if;
  end if;
  return null;
end $$;
revoke all on function public.week_preview_text from public, anon, authenticated;

create or replace function public.push_week_preview(p_force boolean default false) returns int
language plpgsql security definer set search_path = public as $$
declare
  today date := (now() at time zone 'Europe/Warsaw')::date;
  mon date := today + (8 - extract(isodow from today)::int);
  prof jsonb := '{}'::jsonb;
  note text;
  r record;
  body text;
  n int := 0;
  once text := 'week-' || to_char(today + (8 - extract(isodow from today)::int), 'YYYY-MM-DD');
begin
  if to_regclass('public.trainer_profile') is not null then
    select coalesce(data, '{}'::jsonb) into prof from trainer_profile where id = 'me';
    prof := coalesce(prof, '{}'::jsonb);
  end if;
  -- urlop trenera (dziś albo w poniedziałek) — bez zapowiedzi
  if jsonb_typeof(prof -> 'vacation') = 'object'
     and coalesce(prof #>> '{vacation,from}', '') ~ '^\d{4}-\d{2}-\d{2}$' and coalesce(prof #>> '{vacation,to}', '') ~ '^\d{4}-\d{2}-\d{2}$'
     and (prof #>> '{vacation,from}')::date <= mon and (prof #>> '{vacation,to}')::date >= today then
    return 0;
  end if;
  note := nullif(left(trim(coalesce(prof ->> 'weeklyNote', '')), 160), '');
  for r in
    select c.id from clients c
    where coalesce(c.data ->> 'status', 'aktywny') not in ('zakończony', 'pauza')
      and exists (select 1 from push_subscriptions s where s.role = 'client' and s.client_id = c.id)
      and not exists (
        select 1 from jsonb_array_elements(case when jsonb_typeof(c.data -> 'absences') = 'array' then c.data -> 'absences' else '[]'::jsonb end) a
        where coalesce(a ->> 'from', '') ~ '^\d{4}-\d{2}-\d{2}$' and coalesce(a ->> 'to', '') ~ '^\d{4}-\d{2}-\d{2}$'
          and (a ->> 'to') >= (a ->> 'from') and (a ->> 'from')::date <= mon and (a ->> 'to')::date >= today)
      and (p_force or not exists (select 1 from push_log l where l.key = 'client:' || c.id || ':' || once))
  loop
    body := week_preview_text(r.id, mon);
    continue when body is null;
    perform push_send('client', r.id, 'Zapowiedź tygodnia', body || coalesce(' ' || note, ''), '/app/?tydzien=1', 'week', once);
    -- raz na tydzień: wpis w push_log ważny do następnej niedzieli
    update push_log set at = now() + interval '8 days' where key = 'client:' || r.id || ':' || once;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.push_week_preview from public, anon, authenticated;

-- Harmonogram (pg_cron, w UTC): niedziela 17:00 i 18:00 UTC = 19:00 w Polsce latem / zimą; wysyłka tylko o 19:00 czasu polskiego.
create or replace function public.push_week_tick() returns void
language plpgsql security definer set search_path = public as $$
begin
  if extract(isodow from now() at time zone 'Europe/Warsaw') = 7 and extract(hour from now() at time zone 'Europe/Warsaw') = 19 then
    perform push_week_preview();
  end if;
exception when others then
  raise warning 'push_week_tick: %', sqlerrm;
end $$;
revoke all on function public.push_week_tick from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('fitowa-week-preview', '0 17,18 * * 0', 'select public.push_week_tick()');
  else
    raise notice 'pg_cron nie jest włączone — zapowiedź tygodnia nie wychodzi (Database → Extensions → pg_cron, potem uruchom sekcję 28 ponownie).';
  end if;
end $$;
notify pgrst, 'reload schema';

-- ============================================================================================================
-- 31. Powiadomienia: kiedy telefon ostatnio potwierdził subskrypcję (seen_at — aplikacja odnawia ją przy każdym
--     otwarciu) i lista dla trenera „kto ma włączone powiadomienia” (w rozmowie: „… nie ma włączonych powiadomień”).
--     Wymaga sekcji 20. Można uruchomić ponownie.
-- ============================================================================================================
alter table public.push_subscriptions add column if not exists seen_at timestamptz not null default now();

create or replace function public.save_push_subscription(p_endpoint text, p_keys jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare r text; cid text;
begin
  if auth.uid() is null then raise exception 'Brak dostępu'; end if;
  if coalesce(p_endpoint, '') !~ '^https://' or length(p_endpoint) > 1000
     or jsonb_typeof(p_keys -> 'p256dh') <> 'string' or jsonb_typeof(p_keys -> 'auth') <> 'string'
     or length(p_keys ->> 'p256dh') > 200 or length(p_keys ->> 'auth') > 100 then raise exception 'Zła subskrypcja'; end if;
  if is_trainer() then r := 'trainer';
  else
    select id into cid from my_client_ids() id limit 1;
    if cid is null then raise exception 'Brak dostępu'; end if;
    r := 'client';
  end if;
  insert into push_subscriptions (user_id, endpoint, keys, role, client_id, seen_at)
  values (auth.uid(), p_endpoint, jsonb_build_object('p256dh', p_keys ->> 'p256dh', 'auth', p_keys ->> 'auth'), r, cid, now())
  on conflict (endpoint) do update set user_id = excluded.user_id, keys = excluded.keys, role = excluded.role,
    client_id = excluded.client_id, seen_at = now();
  return r;
end $$;
revoke all on function public.save_push_subscription from public, anon;
grant execute on function public.save_push_subscription to authenticated;

-- Trener: podopieczni z co najmniej jednym telefonem z włączonymi powiadomieniami (bez adresów urządzeń).
create or replace function public.push_clients_status() returns table (client_id text, devices int, seen_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_trainer() then raise exception 'Brak dostępu'; end if;
  return query select s.client_id, count(*)::int, max(s.seen_at) from push_subscriptions s
    where s.role = 'client' and s.client_id is not null group by s.client_id;
end $$;
revoke all on function public.push_clients_status from public, anon;
grant execute on function public.push_clients_status to authenticated;
notify pgrst, 'reload schema';

-- ============================================================================================================
-- 32. Podopieczny przenosi trening z planu na inny dzień (np. nie da rady w poniedziałek → wtorek).
--     Funkcja zmienia tylko datę tej jednej jednostki w planie i zapisuje, kto i skąd ją przeniósł
--     (moved: { at, from, by }); plan dalej zmienia tylko trener. Trener dostaje powiadomienie (sekcja 20, jeśli jest).
--     Można uruchomić ponownie.
-- ============================================================================================================
create or replace function public.move_plan_workout(p_plan_id text, p_workout_id text, p_date text, p_from text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  pl record;
  trainer boolean := is_trainer();
  wname text;
  nd jsonb;
  src text := case when coalesce(p_from, '') ~ '^\d{4}-\d{2}-\d{2}$' then p_from end;
begin
  if auth.uid() is null then raise exception 'Brak dostępu'; end if;
  select id, client_id, data into pl from plans where id = p_plan_id;
  if pl.id is null then raise exception 'Nie ma takiego planu'; end if;
  if not (trainer or pl.client_id in (select my_client_ids())) then raise exception 'Brak dostępu'; end if;
  if (pl.data ->> 'template') = 'true' then raise exception 'To szablon, nie plan'; end if;
  if coalesce(p_date, '') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Zła data'; end if;
  if p_date::date < current_date - 1 or p_date::date > current_date + 60 then raise exception 'Data poza zakresem (od wczoraj do 60 dni naprzód)'; end if;
  select k ->> 'name' into wname
  from jsonb_array_elements(case when jsonb_typeof(pl.data -> 'weeks') = 'array' then pl.data -> 'weeks' else '[]'::jsonb end) wk,
       jsonb_array_elements(case when jsonb_typeof(wk -> 'workouts') = 'array' then wk -> 'workouts' else '[]'::jsonb end) k
  where k ->> 'id' = p_workout_id limit 1;
  if wname is null then raise exception 'Nie ma takiego treningu w planie'; end if;
  nd := jsonb_set(pl.data, '{weeks}', coalesce((
    select jsonb_agg(case when jsonb_typeof(wk -> 'workouts') = 'array' then jsonb_set(wk, '{workouts}', coalesce((
             select jsonb_agg(case when k ->> 'id' = p_workout_id
                                   then (k - 'moved') || jsonb_build_object('date', p_date, 'moved',
                                          jsonb_strip_nulls(jsonb_build_object('at', to_jsonb(now()), 'from', src, 'by', case when trainer then 'trainer' else 'client' end)))
                                   else k end order by o2)
             from jsonb_array_elements(wk -> 'workouts') with ordinality t2(k, o2)), '[]'::jsonb))
           else wk end order by o1)
    from jsonb_array_elements(pl.data -> 'weeks') with ordinality t1(wk, o1)), '[]'::jsonb))
    || jsonb_build_object('updatedAt', to_jsonb(now()));
  update plans set data = nd, updated_at = now() where id = p_plan_id;
  if not trainer then
    begin
      perform push_send('trainer', pl.client_id, 'Przeniesiony trening: ' || push_first_name(pl.client_id),
        wname || coalesce(' · ' || push_dm(src), '') || ' → ' || push_dm(p_date), '/app/?c=' || pl.client_id || '&t=Plan', 'move-' || pl.client_id);
    exception when others then null; -- bez sekcji 20 (powiadomień) — przeniesienie i tak zapisane
    end;
  end if;
  return jsonb_build_object('date', p_date);
end $$;
revoke all on function public.move_plan_workout from public, anon;
grant execute on function public.move_plan_workout to authenticated;
notify pgrst, 'reload schema';

-- 33. Łącznik dla Claude (OAuth 2.1, funkcja fitowa-mcp): tokeny wydane zewnętrznym aplikacjom mają claim
--     client_id. Takie tokeny tylko czytają — każdy zapis (także przez funkcje RPC) jest odrzucany.
create or replace function public.block_oauth_writes() returns trigger
language plpgsql set search_path = public as $$
begin
  if coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb ? 'client_id' then
    raise exception 'Połączone aplikacje (np. Claude) mają dostęp tylko do odczytu' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r'
  loop
    execute format('drop trigger if exists zz_block_oauth_writes on public.%I', t);
    execute format('create trigger zz_block_oauth_writes before insert or update or delete on public.%I for each row execute function public.block_oauth_writes()', t);
  end loop;
end $$;

drop policy if exists oauth_no_insert on storage.objects;
drop policy if exists oauth_no_update on storage.objects;
drop policy if exists oauth_no_delete on storage.objects;
create policy oauth_no_insert on storage.objects as restrictive for insert to authenticated
  with check (not (coalesce(auth.jwt(), '{}'::jsonb) ? 'client_id'));
create policy oauth_no_update on storage.objects as restrictive for update to authenticated
  using (not (coalesce(auth.jwt(), '{}'::jsonb) ? 'client_id'));
create policy oauth_no_delete on storage.objects as restrictive for delete to authenticated
  using (not (coalesce(auth.jwt(), '{}'::jsonb) ? 'client_id'));

-- 34. Trening zapisany przez podopiecznego: lista partnerów („withIds”) jak komentarz trenera — ustawia tylko trener
--     (aktualna wersja guard_client_session; zamraża też reviewedAt i coachNote).
create or replace function public.guard_client_session() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
declare k text;
begin
  if is_trainer() then return new; end if;
  if tg_op = 'INSERT' then
    new.data := (new.data - 'clubRate' - 'paymentId' - 'reviewedAt' - 'coachNote' - 'withIds') || jsonb_build_object('charge', 'brak');
  else
    foreach k in array array['charge', 'date', 'locationId', 'clubRate', 'paymentId', 'clientId', 'id', 'reviewedAt', 'coachNote', 'withIds'] loop
      if old.data ? k then
        new.data := jsonb_set(new.data, array[k], old.data -> k);
      else
        new.data := new.data - k;
      end if;
    end loop;
    new.id := old.id;
    new.client_id := old.client_id;
  end if;
  return new;
end $function$;

-- 35. Pliki w folderze podopiecznego: podopieczny usuwa tylko te, które sam dodał (nie pliki trenera).
drop policy if exists client_files_client_delete on storage.objects;
create policy client_files_client_delete on storage.objects for delete to authenticated
  using (bucket_id = 'client-files' and (storage.foldername(name))[1] in (select public.my_client_ids()) and owner = auth.uid());

-- ============================================================================================
-- 36. Ponowna wysyłka z kolejki offline bez dublowania: wiadomość (inbox) i pomiar podopiecznego
--     o tym samym id zapisują się tylko raz (telefon mógł wysłać, ale nie dostać odpowiedzi).
--     Dopisuje warunek do aktualnych wersji funkcji (bez przepisywania ich treści); można uruchomić ponownie.
-- ============================================================================================
do $$
declare d text;
begin
  d := pg_get_functiondef('public.add_client_note(text, jsonb)'::regprocedure);
  if position('fitowa-dedupe' in d) = 0 then
    d := replace(d, E'\n  update clients', E'\n  -- fitowa-dedupe: ta sama wiadomość wysłana ponownie\n  if coalesce(p_note ->> ''id'', '''') <> '''' and exists (select 1 from clients c, jsonb_array_elements(coalesce(c.data -> ''inbox'', ''[]''::jsonb)) n where c.id = p_client_id and n ->> ''id'' = left(p_note ->> ''id'', 40)) then return; end if;\n  update clients');
    execute d;
  end if;
  d := pg_get_functiondef('public.add_measurement(text, jsonb)'::regprocedure);
  if position('fitowa-dedupe' in d) = 0 then
    d := replace(d, E'\n  update clients', E'\n  -- fitowa-dedupe: ten sam pomiar wysłany ponownie\n  if coalesce(p_meas ->> ''id'', '''') <> '''' and exists (select 1 from clients c, jsonb_array_elements(coalesce(c.data -> ''selfMeasurements'', ''[]''::jsonb)) x where c.id = p_client_id and x ->> ''id'' = left(p_meas ->> ''id'', 40)) then return; end if;\n  update clients');
    execute d;
  end if;
end $$;

-- ============================================================================================
-- 37. Połączenie z Google (Arkusze Google ↔ plany): zaszyfrowany klucz odświeżania konta Google trenera.
--     Szyfruje i odszyfrowuje funkcja Edge „google-sheets” (sekret GOOGLE_CLIENT_SECRET) — w bazie jest tylko szyfrogram.
--     Tabela bez polityk RLS: odczyt i zapis wyłącznie przez funkcje poniżej, tylko konto trenera.
-- ============================================================================================
create table if not exists public.google_link (
  id int primary key default 1 check (id = 1),
  enc_refresh text not null,
  email text,
  updated_at timestamptz not null default now()
);
alter table public.google_link enable row level security;
revoke all on public.google_link from anon, authenticated;

create or replace function public.google_link_save(p_enc text, p_email text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_trainer() then raise exception 'Brak dostępu'; end if;
  if length(coalesce(p_enc, '')) < 20 or length(p_enc) > 4000 then raise exception 'Zły klucz'; end if;
  insert into google_link (id, enc_refresh, email, updated_at) values (1, p_enc, left(p_email, 200), now())
  on conflict (id) do update set enc_refresh = excluded.enc_refresh, email = excluded.email, updated_at = now();
end $$;

create or replace function public.google_link_get() returns table (enc_refresh text, email text)
language plpgsql security definer set search_path = public as $$
begin
  if not is_trainer() then raise exception 'Brak dostępu'; end if;
  return query select g.enc_refresh, g.email from google_link g where g.id = 1;
end $$;

create or replace function public.google_link_clear() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_trainer() then raise exception 'Brak dostępu'; end if;
  delete from google_link where id = 1;
end $$;

revoke all on function public.google_link_save(text, text), public.google_link_get(), public.google_link_clear() from public, anon;
grant execute on function public.google_link_save(text, text), public.google_link_get(), public.google_link_clear() to authenticated;

-- 38. Trening przeniesiony przez podopiecznego (sekcja 32) nie wraca na stary dzień, gdy trener zapisze plan
--     z kopii sprzed przeniesienia. Jeśli zapisywana jednostka nie niesie najnowszego przeniesienia z bazy
--     (brak moved.at albo starsze), data i znacznik przeniesienia zostają z bazy. Zapis z aktualnej kopii (to samo moved.at)
--     przechodzi bez zmian — trener nadal może sam zmienić datę. Można uruchomić ponownie.
create or replace function public.guard_plan_moves() returns trigger
language plpgsql set search_path = public as $$
declare
  moves jsonb;
begin
  select coalesce(jsonb_object_agg(k ->> 'id', jsonb_build_object('date', k -> 'date', 'moved', k -> 'moved')), '{}'::jsonb) into moves
  from jsonb_array_elements(case when jsonb_typeof(old.data -> 'weeks') = 'array' then old.data -> 'weeks' else '[]'::jsonb end) wk,
       jsonb_array_elements(case when jsonb_typeof(wk -> 'workouts') = 'array' then wk -> 'workouts' else '[]'::jsonb end) k
  where (k -> 'moved' ->> 'by') = 'client';
  if moves = '{}'::jsonb or jsonb_typeof(new.data -> 'weeks') <> 'array' then return new; end if;
  new.data := jsonb_set(new.data, '{weeks}', coalesce((
    select jsonb_agg(case when jsonb_typeof(wk -> 'workouts') = 'array' then jsonb_set(wk, '{workouts}', coalesce((
             select jsonb_agg(case when moves ? (k ->> 'id')
                                        and coalesce(k -> 'moved' ->> 'at', '') < (moves -> (k ->> 'id') -> 'moved' ->> 'at')
                                   then (k - 'date' - 'moved') || jsonb_strip_nulls(jsonb_build_object('date', moves -> (k ->> 'id') -> 'date', 'moved', moves -> (k ->> 'id') -> 'moved'))
                                   else k end order by o2)
             from jsonb_array_elements(wk -> 'workouts') with ordinality t2(k, o2)), '[]'::jsonb))
           else wk end order by o1)
    from jsonb_array_elements(new.data -> 'weeks') with ordinality t1(wk, o1)), '[]'::jsonb));
  return new;
end $$;
drop trigger if exists guard_plan_moves on public.plans;
create trigger guard_plan_moves before update on public.plans
  for each row execute function public.guard_plan_moves();
notify pgrst, 'reload schema';

-- 40. „Nie dam rady”: podopieczny odpuszcza jeden trening z planu (albo cofa odpuszczenie). Jednostka dostaje
--     skipped: { at, by, reason } — nie jest zaległa, plan idzie dalej, ale nie liczy się jako wykonana.
--     Trener dostaje powiadomienie i może ją przywrócić (wtedy zapisuje unskipped = skipped.at).
--     Wyzwalacz guard_plan_moves pilnuje też odpuszczeń: zapis planu ze starej kopii ich nie kasuje.
--     Można uruchomić ponownie.
create or replace function public.skip_plan_workout(p_plan_id text, p_workout_id text, p_reason text default null, p_undo boolean default false)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  pl record;
  trainer boolean := is_trainer();
  wname text;
  was jsonb;
  nd jsonb;
  why text := nullif(left(trim(coalesce(p_reason, '')), 80), '');
begin
  if auth.uid() is null then raise exception 'Brak dostępu'; end if;
  select id, client_id, data into pl from plans where id = p_plan_id for update;
  if pl.id is null then raise exception 'Nie ma takiego planu'; end if;
  if not (trainer or pl.client_id in (select my_client_ids())) then raise exception 'Brak dostępu'; end if;
  if (pl.data ->> 'template') = 'true' then raise exception 'To szablon, nie plan'; end if;
  select k ->> 'name', k -> 'skipped' into wname, was
  from jsonb_array_elements(case when jsonb_typeof(pl.data -> 'weeks') = 'array' then pl.data -> 'weeks' else '[]'::jsonb end) wk,
       jsonb_array_elements(case when jsonb_typeof(wk -> 'workouts') = 'array' then wk -> 'workouts' else '[]'::jsonb end) k
  where k ->> 'id' = p_workout_id limit 1;
  if wname is null then raise exception 'Nie ma takiego treningu w planie'; end if;
  if p_undo and was is null then return jsonb_build_object('skipped', false); end if;
  nd := jsonb_set(pl.data, '{weeks}', coalesce((
    select jsonb_agg(case when jsonb_typeof(wk -> 'workouts') = 'array' then jsonb_set(wk, '{workouts}', coalesce((
             select jsonb_agg(case when k ->> 'id' = p_workout_id
                                   then case when p_undo
                                             then (k - 'skipped') || jsonb_build_object('unskipped', was -> 'at')
                                             else (k - 'skipped' - 'unskipped') || jsonb_build_object('skipped',
                                                    jsonb_strip_nulls(jsonb_build_object('at', to_jsonb(now()), 'by', case when trainer then 'trainer' else 'client' end, 'reason', why)))
                                        end
                                   else k end order by o2)
             from jsonb_array_elements(wk -> 'workouts') with ordinality t2(k, o2)), '[]'::jsonb))
           else wk end order by o1)
    from jsonb_array_elements(pl.data -> 'weeks') with ordinality t1(wk, o1)), '[]'::jsonb))
    || jsonb_build_object('updatedAt', to_jsonb(now()));
  update plans set data = nd, updated_at = now() where id = p_plan_id;
  if not trainer then
    begin
      perform push_send('trainer', pl.client_id,
        case when p_undo then 'Jednak zrobi trening: ' else 'Odpuszczony trening: ' end || push_first_name(pl.client_id),
        wname || coalesce(' · ' || why, ''), '/app/?c=' || pl.client_id || '&t=Plan', 'skip-' || pl.client_id);
    exception when others then null; -- bez powiadomień — zapis i tak zostaje
    end;
  end if;
  return jsonb_build_object('skipped', not p_undo);
end $$;
revoke all on function public.skip_plan_workout from public, anon;
grant execute on function public.skip_plan_workout to authenticated;

create or replace function public.guard_plan_moves() returns trigger
language plpgsql set search_path = public as $$
declare
  moves jsonb;
  skips jsonb;
begin
  if jsonb_typeof(new.data -> 'weeks') <> 'array' then return new; end if;
  select coalesce(jsonb_object_agg(k ->> 'id', jsonb_build_object('date', k -> 'date', 'moved', k -> 'moved')) filter (where (k -> 'moved' ->> 'by') = 'client'), '{}'::jsonb),
         coalesce(jsonb_object_agg(k ->> 'id', k -> 'skipped') filter (where (k -> 'skipped' ->> 'by') = 'client'), '{}'::jsonb)
    into moves, skips
  from jsonb_array_elements(case when jsonb_typeof(old.data -> 'weeks') = 'array' then old.data -> 'weeks' else '[]'::jsonb end) wk,
       jsonb_array_elements(case when jsonb_typeof(wk -> 'workouts') = 'array' then wk -> 'workouts' else '[]'::jsonb end) k;
  if moves = '{}'::jsonb and skips = '{}'::jsonb then return new; end if;
  new.data := jsonb_set(new.data, '{weeks}', coalesce((
    select jsonb_agg(case when jsonb_typeof(wk -> 'workouts') = 'array' then jsonb_set(wk, '{workouts}', coalesce((
             select jsonb_agg(
               (case when moves ? (k ->> 'id')
                          and coalesce(k -> 'moved' ->> 'at', '') < (moves -> (k ->> 'id') -> 'moved' ->> 'at')
                     then (k - 'date' - 'moved') || jsonb_strip_nulls(jsonb_build_object('date', moves -> (k ->> 'id') -> 'date', 'moved', moves -> (k ->> 'id') -> 'moved'))
                     else k end)
               -- odpuszczenie podopiecznego zostaje, chyba że zapis świadomie je cofa (unskipped = skipped.at)
               || (case when skips ? (k ->> 'id') and not (k ? 'skipped')
                             and coalesce(k ->> 'unskipped', '') <> (skips -> (k ->> 'id') ->> 'at')
                        then jsonb_build_object('skipped', skips -> (k ->> 'id'))
                        else '{}'::jsonb end)
               order by o2)
             from jsonb_array_elements(wk -> 'workouts') with ordinality t2(k, o2)), '[]'::jsonb))
           else wk end order by o1)
    from jsonb_array_elements(new.data -> 'weeks') with ordinality t1(wk, o1)), '[]'::jsonb));
  return new;
end $$;
notify pgrst, 'reload schema';

-- 39. Naprawa bazy na żywo (przegląd 12.2026): brakował wyzwalacz guard_client_owned (sekcja 11)
--     i tabela trainer_notes (sekcja 15). Blokada zapisu dla połączonych aplikacji (sekcja 33) obejmuje
--     też tabele dodane później — ta pętla musi zostać NA KOŃCU pliku.
drop trigger if exists guard_client_owned on public.clients;
create trigger guard_client_owned before update on public.clients
  for each row execute function public.guard_client_owned();

do $$
declare t text;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r'
  loop
    execute format('drop trigger if exists zz_block_oauth_writes on public.%I', t);
    execute format('create trigger zz_block_oauth_writes before insert or update or delete on public.%I for each row execute function public.block_oauth_writes()', t);
  end loop;
end $$;
notify pgrst, 'reload schema';

-- 2026-12-13: stała ścieżka schematu dla funkcji pomocniczych i strażników; RPC i funkcje wyzwalaczy niedostępne bez logowania
alter function public.auto_e1(jsonb,jsonb,jsonb) set search_path = public, extensions;
alter function public.auto_ex(jsonb) set search_path = public, extensions;
alter function public.auto_fill(text,jsonb) set search_path = public, extensions;
alter function public.auto_fmt(numeric) set search_path = public, extensions;
alter function public.auto_num(jsonb) set search_path = public, extensions;
alter function public.auto_reps(jsonb) set search_path = public, extensions;
alter function public.auto_treningi(integer) set search_path = public, extensions;
alter function public.client_absent(jsonb,date) set search_path = public, extensions;
alter function public.guard_client_athlete_live() set search_path = public, extensions;
alter function public.guard_client_auto_replies() set search_path = public, extensions;
alter function public.guard_client_consents() set search_path = public, extensions;
alter function public.guard_client_entries26() set search_path = public, extensions;
alter function public.guard_client_intake() set search_path = public, extensions;
alter function public.guard_client_owned() set search_path = public, extensions;
alter function public.push_dm(text) set search_path = public, extensions;
revoke execute on function public.save_habit_day(text,text,jsonb) from public, anon;
grant execute on function public.save_habit_day(text,text,jsonb) to authenticated;
revoke execute on function public.push_on_appointments() from public, anon, authenticated;
revoke execute on function public.push_on_clients() from public, anon, authenticated;
revoke execute on function public.push_on_plans() from public, anon, authenticated;
revoke execute on function public.push_on_sessions() from public, anon, authenticated;

-- 30. (grudzień 2026) Własne pytania w raporcie tygodniowym i reakcje trenera.
--     Wdrożone w bazie migracjami „report_answers_and_inbox_react” i „session_coach_react_guard_push” (kod: sekcja 69):
--     a) save_client_entry (weeklyReports): pole answers = [{q, a}] (najwyżej 10, q ≤ 200, a ≤ 1000 znaków);
--     b) guard_client_owned: pole react w inbox ustawia tylko zapis trenera (podopieczny nie zmienia reakcji);
--     c) guard_client_session: coachReact jak coachNote — tylko trener;
--     d) push_on_sessions: powiadomienie „Trener zareagował 💪” po ustawieniu coachReact przez trenera.

-- 31. Wydajność RLS: auth.uid() liczone raz na zapytanie, indeks pod klucz obcy subskrypcji push
alter policy own_row on public.trainers using (user_id = (select auth.uid()));
alter policy own_read on public.push_subscriptions using (user_id = (select auth.uid()));
alter policy own_delete on public.push_subscriptions using (user_id = (select auth.uid()));
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

-- ============================================================================================================
-- 41. Automatyczne wiadomości: nowa reguła „Rocznica współpracy” (Ustawienia → „Automatyczne wiadomości”).
--     W dniu, gdy od początku współpracy mija 3, 6 lub 12 miesięcy (progi do wyboru, rules.anniversary.months,
--     liczby 1–12; brak = 3, 6, 12), potem co 12 miesięcy (24, 36…). Początek: clients.data.startDate, a bez niej
--     data pierwszego treningu. Okno 2 dni jak inne zdarzenia (jeden dzień przerwy w harmonogramie jej nie gubi).
--     Klucz deduplikacji: liczba miesięcy. Nie idzie przy pauzie ani zakończonej współpracy, ani w czasie urlopu
--     trenera (warunek w auto_message_deliver, sekcja 29). Pola treści: {imię}, {miesiące} („pół roku”, „rok”,
--     „2 lata”), {treningi} (treningi od początku współpracy). Kolejność: urodziny, pierwszy trening, N-ty trening,
--     rocznica, rekord, pakiet, przerwa. Logika jak w aplikacji: src/lib/autoMessages.ts. Można uruchomić ponownie.
-- =====================================================================================================
create or replace function public.auto_months_text(m int) returns text
language sql immutable set search_path = public, extensions as $$
  select case
    when m = 6 then 'pół roku'
    when m = 18 then 'półtora roku'
    when m = 12 then 'rok'
    when m > 12 and m % 12 = 0 then (m / 12) || ' ' || case
      when (m / 12) % 10 between 2 and 4 and ((m / 12) % 100 < 12 or (m / 12) % 100 > 14) then 'lata' else 'lat' end
    else m || ' ' || case when m = 1 then 'miesiąc'
                          when m % 10 between 2 and 4 and (m % 100 < 12 or m % 100 > 14) then 'miesiące'
                          else 'miesięcy' end
  end;
$$;
revoke all on function public.auto_months_text from public, anon, authenticated;

-- auto_fill — pola z sekcji 25 + {miesiące}, {treningi}.
create or replace function public.auto_fill(tpl text, vars jsonb) returns text
language plpgsql immutable set search_path = public, extensions as $$
declare t text := coalesce(tpl, ''); f record;
begin
  for f in select * from (values ('imię', 'imi[eę]'), ('dni', 'dni'), ('ćwiczenie', '[cć]wiczenie'), ('wynik', 'wynik'),
                                 ('zostało', 'zosta[lł]o'), ('liczba', 'liczba'), ('miesiące', 'miesi[aą]ce'), ('treningi', 'treningi')) x(k, re) loop
    if vars ? f.k then
      t := regexp_replace(t, '\{\s*' || f.re || '\s*\}', replace(vars ->> f.k, '\', '\\'), 'gi');
    end if;
  end loop;
  return trim(t);
end $$;

-- auto_messages_run — treść z sekcji 25 bez zmian + reguła (g) rocznica współpracy (między N-tym treningiem a rekordem).
create or replace function public.auto_messages_run() returns int
language plpgsql security definer set search_path = public as $$
declare
  today date := (now() at time zone 'Europe/Warsaw')::date;
  win date := today - 2;
  rules jsonb;
  c record; s record; e jsonb; ex jsonb;
  cand jsonb; x jsonb;
  nm text; paused boolean; n int; first_date date; last_date date; d int; xd int; m int; mdate date;
  best jsonb; v numeric; b numeric; rec_day date; rec_sid text; rec_name text; rec_gain numeric; rec_load numeric; rec_reps numeric; rec_e1 numeric;
  pk_total numeric; pk_used int; pk_left int; pk_id text;
  an_start date; an_m int; an_n int; an_months int[];
  sent int := 0;
  on_ text[];
begin
  select r.data -> 'rules' into rules from auto_message_rules r where r.id = 'rules';
  if rules is null then return 0; end if;
  select coalesce(array_agg(k), '{}') into on_ from jsonb_object_keys(rules) k
  where (rules -> k ->> 'on') = 'true' and length(trim(coalesce(rules -> k ->> 'text', ''))) > 0;
  if cardinality(on_) = 0 then return 0; end if;

  for c in
    select cl.id, cl.data from clients cl
    where coalesce(cl.data ->> 'status', 'aktywny') <> 'zakończony'
      and length(trim(coalesce(cl.email, cl.data ->> 'email', ''))) > 0
      -- najwyżej jedna automatyczna wiadomość dziennie
      and not exists (select 1 from auto_message_log l where l.client_id = cl.id and (l.at at time zone 'Europe/Warsaw')::date = today)
  loop
   begin -- błąd u jednego podopiecznego nie zatrzymuje pozostałych
    nm := coalesce(nullif(split_part(trim(c.data ->> 'name'), ' ', 1), ''), 'Cześć');
    paused := (c.data ->> 'status') = 'pauza';
    cand := '[]'::jsonb; -- w kolejności: urodziny, pierwszy, N-ty, rocznica, rekord, pakiet, przerwa

    -- (e) urodziny
    if 'birthday' = any (on_) and (c.data ->> 'dob') ~ '^\d{4}-\d{2}-\d{2}'
       and (substr(c.data ->> 'dob', 6, 5) = to_char(today, 'MM-DD')
            or (substr(c.data ->> 'dob', 6, 5) = '02-29' and to_char(today, 'MM-DD') = '02-28'
                and extract(day from (date_trunc('year', today) + interval '1 month 28 days')::date) <> 29)) then
      cand := cand || jsonb_build_array(jsonb_build_object('kind', 'birthday', 'key', extract(year from today)::text, 'vars', '{}'::jsonb));
    end if;

    if not paused then
      select count(*), min((data ->> 'date')::date), max((data ->> 'date')::date) into n, first_date, last_date
      from sessions where client_id = c.id and (data ->> 'date') ~ '^\d{4}-\d{2}-\d{2}$' and (data ->> 'date')::date <= today;

      -- (a) pierwszy trening
      if 'first' = any (on_) and n >= 1 and first_date >= win then
        cand := cand || jsonb_build_array(jsonb_build_object('kind', 'first', 'key', 'first', 'vars', '{}'::jsonb));
      end if;

      -- (f) N-ty trening (największy próg, którego trening wypadł w ostatnich 2 dniach)
      if 'milestone' = any (on_) and n >= 2 then
        for m in select y::int from jsonb_array_elements_text(case when jsonb_typeof(rules #> '{milestone,counts}') = 'array' then rules #> '{milestone,counts}' else '[10,25,50,100]'::jsonb end) y
                 where y ~ '^\d{1,4}$' and y::int between 2 and 1000 order by y::int desc loop
          continue when n < m;
          select (data ->> 'date')::date into mdate from sessions
          where client_id = c.id and (data ->> 'date') ~ '^\d{4}-\d{2}-\d{2}$' and (data ->> 'date')::date <= today
          order by data ->> 'date', coalesce(data ->> 'createdAt', ''), id offset m - 1 limit 1;
          if mdate >= win then
            cand := cand || jsonb_build_array(jsonb_build_object('kind', 'milestone', 'key', m::text, 'vars', jsonb_build_object('liczba', m)));
            exit;
          end if;
        end loop;
      end if;

      -- (g) rocznica współpracy: progi z reguły (domyślnie 3, 6, 12 miesięcy), potem co 12 miesięcy (24, 36…);
      --     dzień rocznicy w ostatnich 2 dniach; początek: startDate z profilu, a bez niej pierwszy trening; klucz = miesiące
      if 'anniversary' = any (on_) and n >= 1 then
        begin
          an_start := case when coalesce(c.data ->> 'startDate', '') ~ '^\d{4}-\d{2}-\d{2}' then substr(c.data ->> 'startDate', 1, 10)::date else first_date end;
        exception when others then an_start := first_date; -- zła data w profilu
        end;
        an_m := null;
        if an_start < today then
          an_months := array(select distinct y::int from jsonb_array_elements_text(case when jsonb_typeof(rules #> '{anniversary,months}') = 'array' then rules #> '{anniversary,months}' else '[]'::jsonb end) y
                             where y ~ '^\d{1,2}$' and y::int between 1 and 12);
          if cardinality(an_months) = 0 then an_months := array[3, 6, 12]; end if;
          for m in
            select t.y from (
              select unnest(an_months) y
              union
              select g from generate_series(24, extract(year from age(today, an_start))::int * 12 + extract(month from age(today, an_start))::int + 1, 12) g
            ) t order by t.y desc
          loop
            if (an_start + make_interval(months => m))::date between win and today then an_m := m; exit; end if;
          end loop;
          if an_m is not null then
            select count(*) into an_n from sessions
            where client_id = c.id and (data ->> 'date') ~ '^\d{4}-\d{2}-\d{2}$' and (data ->> 'date')::date between an_start and today;
            cand := cand || jsonb_build_array(jsonb_build_object('kind', 'anniversary', 'key', an_m::text,
              'vars', jsonb_build_object('miesiące', auto_months_text(an_m), 'treningi', auto_treningi(an_n))));
          end if;
        end if;
      end if;

      -- (c) rekord: e1RM wyższy o > 0,05 kg niż najlepszy wcześniejszy; najnowszy trening z ostatnich 2 dni
      if 'record' = any (on_) and n >= 2
         and not exists (select 1 from auto_message_log l where l.client_id = c.id and l.kind = 'record' and l.at > now() - interval '2 days') then
        best := '{}'::jsonb; rec_day := null; rec_gain := null;
        for s in select id, data from sessions
                 where client_id = c.id and (data ->> 'date') ~ '^\d{4}-\d{2}-\d{2}$' and (data ->> 'date')::date <= today
                 order by data ->> 'date', coalesce(data ->> 'createdAt', ''), id loop
          for e in select y from jsonb_array_elements(case when jsonb_typeof(s.data -> 'exercises') = 'array' then s.data -> 'exercises' else '[]'::jsonb end) y loop
            continue when jsonb_typeof(e -> 'name') is distinct from 'string';
            ex := auto_ex(e);
            continue when ex is null;
            v := (ex ->> 'e1')::numeric;
            b := (best ->> (e ->> 'name'))::numeric;
            if b is not null and v > b + 0.05 and (s.data ->> 'date')::date >= win
               and (rec_day is null or (s.data ->> 'date')::date > rec_day or ((s.data ->> 'date')::date = rec_day and v - b > rec_gain)) then
              rec_day := (s.data ->> 'date')::date; rec_sid := s.id; rec_name := e ->> 'name'; rec_gain := v - b;
              rec_load := (ex ->> 'load')::numeric; rec_reps := (ex ->> 'reps')::numeric; rec_e1 := v;
            end if;
            if b is null or v > b then best := best || jsonb_build_object(e ->> 'name', v); end if;
          end loop;
        end loop;
        if rec_day is not null then
          cand := cand || jsonb_build_array(jsonb_build_object('kind', 'record', 'key', rec_sid, 'vars', jsonb_build_object(
            'ćwiczenie', rec_name,
            'wynik', case when coalesce(rec_load, 0) > 0
                          then auto_fmt(rec_load) || ' kg' || case when coalesce(rec_reps, 0) > 0 then ' × ' || floor(rec_reps)::int else '' end
                          else 'szac. 1RM ' || auto_fmt(round(rec_e1, 1)) || ' kg' end)));
        end if;
      end if;

      -- (d) pakiet: zostało od 1 do N treningów (raz na pakiet = ostatnią płatność „pakiet”)
      if 'package' = any (on_) and jsonb_typeof(c.data -> 'payments') = 'array' then
        select sum(coalesce(auto_num(p -> 'sessions'), 0)) into pk_total from jsonb_array_elements(c.data -> 'payments') p where p ->> 'type' = 'pakiet';
        if pk_total is not null then
          select coalesce(nullif(p ->> 'id', ''), p ->> 'date') into pk_id from jsonb_array_elements(c.data -> 'payments') with ordinality t(p, ord)
          where p ->> 'type' = 'pakiet' order by coalesce(p ->> 'date', '') desc, ord limit 1;
          select count(*) into pk_used from sessions where client_id = c.id and data ->> 'charge' = 'pakiet';
          pk_used := pk_used + case when jsonb_typeof(c.data -> 'noShowCharges') = 'array' then jsonb_array_length(c.data -> 'noShowCharges') else 0 end;
          pk_left := (pk_total - pk_used)::int;
          xd := coalesce(case when (rules #>> '{package,left}') ~ '^\d{1,2}$' then (rules #>> '{package,left}')::int end, 2);
          if pk_left between 1 and least(greatest(xd, 1), 10) and pk_id is not null then
            cand := cand || jsonb_build_array(jsonb_build_object('kind', 'package', 'key', pk_id, 'vars', jsonb_build_object('zostało', auto_treningi(pk_left))));
          end if;
        end if;
      end if;

      -- (b) X dni bez treningu (od X do X + 30 dni), bez zgłoszonej nieobecności w ostatnich X dniach
      --     (clients.data.absences z sekcji 26: od–do włącznie; to < from = odwołana)
      xd := coalesce(case when (rules #>> '{inactive,days}') ~ '^\d{1,3}$' then (rules #>> '{inactive,days}')::int end, 7);
      xd := least(greatest(xd, 3), 90);
      if 'inactive' = any (on_) and n >= 1
         and not exists (
           select 1 from jsonb_array_elements(case when jsonb_typeof(c.data -> 'absences') = 'array' then c.data -> 'absences' else '[]'::jsonb end) a
           where (a ->> 'from') ~ '^\d{4}-\d{2}-\d{2}$' and (a ->> 'to') ~ '^\d{4}-\d{2}-\d{2}$'
             and (a ->> 'to') >= (a ->> 'from') and (a ->> 'from')::date <= today and (a ->> 'to')::date >= today - xd + 1) then
        d := today - last_date;
        if d >= xd and d <= xd + 30 then
          cand := cand || jsonb_build_array(jsonb_build_object('kind', 'inactive', 'key', last_date::text, 'vars', jsonb_build_object('dni', d)));
        end if;
      end if;
    end if;

    -- pierwsza niewysłana (wg kolejności) — jedna na podopiecznego
    for x in select y from jsonb_array_elements(cand) y loop
      if not exists (select 1 from auto_message_log l where l.client_id = c.id and l.kind = x ->> 'kind' and l.key = x ->> 'key') then
        if auto_message_deliver(c.id, x ->> 'kind', x ->> 'key',
             auto_fill(rules -> (x ->> 'kind') ->> 'text', jsonb_build_object('imię', nm) || (x -> 'vars'))) then
          sent := sent + 1;
        end if;
        exit;
      end if;
    end loop;
   exception when others then
    raise warning 'auto_messages_run (%): %', c.id, sqlerrm;
   end;
  end loop;
  return sent;
end $$;
revoke all on function public.auto_messages_run from public, anon, authenticated;
notify pgrst, 'reload schema';

-- ============================================================================================================
-- 42. Przypomnienie o wizycie: kiedy (Ustawienia → Mój profil → „Wizyty i godziny pracy”, trainer_profile.data.visitReminder):
--     'morning' (brak pola, domyślnie) — jak dotąd poranne „Masz dziś trening” o 7:00 (push_daily_reminders);
--     'before2h' — push, gdy do wizyty zostało od 1 do 3 godzin (pierwsze sprawdzenie o pełnej godzinie, zwykle
--                  dokładnie 2 godziny przed): „Trening o 17:00 w Studio. Za 2 godziny.” Raz na wizytę (push_log);
--     'evening'  — o 20:00 push o jutrzejszych wizytach: „Jutro trening o 17:00 w Studio.” Raz na dzień (push_log).
--     Przy 'before2h' / 'evening' poranne przypomnienie dotyczy tylko treningów z planu (bez wizyt) — bez dubli.
--     Tylko status „aktywny”, z włączonymi powiadomieniami, bez zgłoszonej nieobecności w dniu wizyty; wizyta
--     zaplanowana (planned) i bez zapisanego treningu. Harmonogram „fitowa-push-daily” chodzi odtąd co godzinę
--     (7:00 i 8:00 bez zmian — funkcje sprawdzają godzinę polską). Logika jak w aplikacji: src/lib/visitReminder.ts.
--     Wymaga sekcji 20, 26 i 29 (pg_net, pg_cron, trainer_profile). Można uruchomić ponownie.
-- ============================================================================================================
create or replace function public.visit_reminder_mode() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select case when data ->> 'visitReminder' in ('before2h', 'evening') then data ->> 'visitReminder' end
                   from trainer_profile where id = 'me'), 'morning');
$$;
revoke all on function public.visit_reminder_mode from public, anon, authenticated;

-- „godzinę”, „2 godziny”, „2,5 godziny”, „1 godz. 45 min” (jak inHours w lib/visitReminder.ts).
create or replace function public.visit_in_hours(m int) returns text
language sql immutable set search_path = public, extensions as $$
  select case when m = 60 then 'godzinę'
              when m % 60 = 0 then (m / 60) || ' godziny'
              when m % 60 = 30 then (m / 60) || ',5 godziny'
              when m < 60 then m || ' min'
              else (m / 60) || ' godz. ' || (m % 60) || ' min' end;
$$;
revoke all on function public.visit_in_hours from public, anon, authenticated;

-- „Trening o 17:00 w Studio” (rodzaj wizyty zamiast „Trening”; miejsce z listy miejsc, a bez niej opis miejsca).
create or replace function public.visit_line(ad jsonb, loc_name text) returns text
language sql immutable set search_path = public, extensions as $$
  select coalesce(nullif(trim(ad ->> 'kind'), ''), 'Trening') || ' o ' || regexp_replace(ad ->> 'time', '^0(\d)', '\1')
         || coalesce(' w ' || coalesce(nullif(trim(loc_name), ''), nullif(trim(ad ->> 'location'), '')), '');
$$;
revoke all on function public.visit_line from public, anon, authenticated;

create or replace function public.push_visit_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare
  tick timestamp := date_trunc('hour', now() at time zone 'Europe/Warsaw'); -- pełna godzina sprawdzenia
  today date := (date_trunc('hour', now() at time zone 'Europe/Warsaw'))::date;
  vmode text := visit_reminder_mode();
  r record; n int := 0; mins int; once text; ln text;
begin
  if vmode = 'before2h' then
    for r in
      select a.id, a.client_id, a.data ad, l.data ->> 'name' loc_name
      from appointments a
      join clients c on c.id = a.client_id
      left join locations l on l.id = a.data ->> 'locationId'
      where a.data ->> 'status' = 'planned' and coalesce(a.data ->> 'sessionId', '') = ''
        and a.data ->> 'date' in (today::text, (today + 1)::text)
        and coalesce(a.data ->> 'time', '') ~ '^([01]?\d|2[0-3]):[0-5]\d$'
        and coalesce(c.data ->> 'status', 'aktywny') = 'aktywny'
        and exists (select 1 from push_subscriptions s where s.role = 'client' and s.client_id = a.client_id)
        and not client_absent(c.data, case when a.data ->> 'date' ~ '^\d{4}-\d{2}-\d{2}$' then (a.data ->> 'date')::date end)
    loop
     begin
      mins := (extract(epoch from (((r.ad ->> 'date')::date + (r.ad ->> 'time')::time) - tick)) / 60)::int;
      continue when mins < 60 or mins >= 180;
      once := 'visit-' || r.id || '-' || (r.ad ->> 'date') || '-' || (r.ad ->> 'time');
      continue when exists (select 1 from push_log where key = 'client:' || r.client_id || ':' || once);
      perform push_send('client', r.client_id, 'Niedługo wizyta', visit_line(r.ad, r.loc_name) || '. Za ' || visit_in_hours(mins) || '.', '/app/', 'visit', once);
      update push_log set at = now() + interval '3 days' where key = 'client:' || r.client_id || ':' || once;
      n := n + 1;
     exception when others then
      raise warning 'push_visit_reminders (%): %', r.id, sqlerrm;
     end;
    end loop;
  elsif vmode = 'evening' and extract(hour from tick) = 20 then
    for r in
      select a.client_id, count(*) cnt,
             string_agg(lower(left(visit_line(a.data, l.data ->> 'name'), 1)) || substr(visit_line(a.data, l.data ->> 'name'), 2), ', '
                        order by (a.data ->> 'time')::time) lines
      from appointments a
      join clients c on c.id = a.client_id
      left join locations l on l.id = a.data ->> 'locationId'
      where a.data ->> 'status' = 'planned' and coalesce(a.data ->> 'sessionId', '') = ''
        and a.data ->> 'date' = (today + 1)::text
        and coalesce(a.data ->> 'time', '') ~ '^([01]?\d|2[0-3]):[0-5]\d$'
        and coalesce(c.data ->> 'status', 'aktywny') = 'aktywny'
        and exists (select 1 from push_subscriptions s where s.role = 'client' and s.client_id = a.client_id)
        and not client_absent(c.data, today + 1)
      group by a.client_id
    loop
     begin
      once := 'visit-eve-' || (today + 1)::text;
      continue when exists (select 1 from push_log where key = 'client:' || r.client_id || ':' || once);
      ln := case when r.cnt = 1 then 'Jutro ' || r.lines || '.' else 'Jutro: ' || r.lines || '.' end;
      perform push_send('client', r.client_id, case when r.cnt = 1 then 'Jutro wizyta' else 'Jutro wizyty' end, ln, '/app/', 'visit', once);
      update push_log set at = now() + interval '3 days' where key = 'client:' || r.client_id || ':' || once;
      n := n + 1;
     exception when others then
      raise warning 'push_visit_reminders (%): %', r.client_id, sqlerrm;
     end;
    end loop;
  end if;
  return n;
end $$;
revoke all on function public.push_visit_reminders from public, anon, authenticated;

-- push_daily_reminders — treść z sekcji 26; wizyty tylko w trybie „rano” (inaczej sam trening z planu).
create or replace function public.push_daily_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; today date := (now() at time zone 'Europe/Warsaw')::date; vmode text := visit_reminder_mode();
begin
  for r in
    select c.id,
      (select min(a.data ->> 'time') from appointments a where vmode = 'morning' and a.client_id = c.id and a.data ->> 'date' = today::text and a.data ->> 'status' = 'planned' and coalesce(a.data ->> 'kind', '') = '') appt_time,
      -- wizyta inna niż trening (konsultacja, masaż, własne): osobny tekst przypomnienia
      (select (a.data ->> 'kind') || ' o ' || coalesce(a.data ->> 'time', '') from appointments a where vmode = 'morning' and a.client_id = c.id and a.data ->> 'date' = today::text and a.data ->> 'status' = 'planned' and coalesce(a.data ->> 'kind', '') <> '' order by a.data ->> 'time' limit 1) other_visit,
      (select k ->> 'name' from plans p,
              jsonb_array_elements(case when jsonb_typeof(p.data -> 'weeks') = 'array' then p.data -> 'weeks' else '[]'::jsonb end) with ordinality wk(w, wi),
              jsonb_array_elements(case when jsonb_typeof(w -> 'workouts') = 'array' then w -> 'workouts' else '[]'::jsonb end) k
        where p.client_id = c.id
          and (k ->> 'date' = today::text
               or ((p.data ->> 'active') = 'true' and coalesce(p.data ->> 'extra', '') <> 'true' and (p.data ->> 'startDate') ~ '^\d{4}-\d{2}-\d{2}$'
                   and (k ->> 'day') ~ '^[1-7]$'
                   and date_trunc('week', (p.data ->> 'startDate')::date)::date + ((wi - 1) * 7 + (k ->> 'day')::int - 1)::int = today))
        limit 1) wo_name
    from clients c
    where coalesce(c.data ->> 'status', 'aktywny') = 'aktywny'
      and exists (select 1 from push_subscriptions s where s.role = 'client' and s.client_id = c.id)
      and not exists (select 1 from sessions s where s.client_id = c.id and s.data ->> 'date' = today::text)
      and not client_absent(c.data, today)
  loop
    continue when r.appt_time is null and r.wo_name is null and r.other_visit is null;
    if r.appt_time is null and r.wo_name is null then
      perform push_send('client', r.id, 'Masz dziś wizytę', r.other_visit, '/app/', 'daily', 'daily-' || today);
    else
      perform push_send('client', r.id, 'Masz dziś trening',
        case when r.appt_time is not null then 'Wizyta o ' || r.appt_time else r.wo_name end
          || case when r.other_visit is not null then '. Także: ' || r.other_visit else '' end, '/app/', 'daily', 'daily-' || today);
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.push_daily_reminders from public, anon, authenticated;

-- Harmonogram co godzinę: przypomnienia o wizytach (2 h przed / 20:00); 7:00 i 8:00 jak w sekcji 21.
create or replace function public.push_daily_tick() returns void
language plpgsql security definer set search_path = public as $$
declare h int := extract(hour from now() at time zone 'Europe/Warsaw');
begin
  begin
    perform push_visit_reminders();
  exception when others then
    raise warning 'push_visit_reminders: %', sqlerrm;
  end;
  if h = 7 then perform push_daily_reminders(); end if;
  if h = 8 then perform push_checkin_reminders(); end if;
end $$;
revoke all on function public.push_daily_tick from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('fitowa-push-daily', '0 * * * *', 'select public.push_daily_tick()');
  else
    raise notice 'pg_cron nie jest włączone — przypomnienia wyłączone (Database → Extensions → pg_cron, potem uruchom sekcję 42 ponownie).';
  end if;
end $$;
-- ============================================================================================================
-- 43. Zgłoszenia ze strony (formularz kontaktowy sebastianpalej.pl) → lista „Zainteresowani” w Podopiecznych.
--     Tabela leads widzi i zmienia tylko trener (RLS); anon nie ma do niej dostępu. Strona bez logowania
--     dodaje zgłoszenie wyłącznie przez submit_lead (SECURITY DEFINER), która zwraca tylko true / false.
--     Limity: najwyżej 5 zgłoszeń z tego samego e-maila albo telefonu na dobę i 200 zgłoszeń ze strony na dobę.
--     client_id = id podopiecznego utworzonego ze zgłoszenia (bez klucza obcego: import / przywracanie danych
--     podmienia wiersze clients). Można uruchomić ponownie.
-- ============================================================================================================
create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null,
  email text,
  phone text,
  goal text,
  message text,
  source text not null default 'strona',
  status text not null default 'nowe',
  note text,
  client_id text
);
alter table public.leads drop constraint if exists leads_name_len;
alter table public.leads add constraint leads_name_len check (char_length(btrim(name)) between 1 and 120);
alter table public.leads drop constraint if exists leads_fields_len;
alter table public.leads add constraint leads_fields_len check (
  coalesce(char_length(email), 0) <= 200 and coalesce(char_length(phone), 0) <= 40
  and coalesce(char_length(goal), 0) <= 200 and coalesce(char_length(message), 0) <= 2000
  and coalesce(char_length(note), 0) <= 2000 and coalesce(char_length(client_id), 0) <= 100);
alter table public.leads drop constraint if exists leads_source_ok;
alter table public.leads add constraint leads_source_ok check (source in ('strona', 'polecenie', 'instagram', 'reczne'));
alter table public.leads drop constraint if exists leads_status_ok;
alter table public.leads add constraint leads_status_ok check (status in ('nowe', 'kontakt', 'konsultacja', 'podopieczny', 'bez odpowiedzi', 'odrzucone'));
create index if not exists leads_created_idx on public.leads (created_at desc);

alter table public.leads enable row level security;
revoke all on table public.leads from public, anon;
grant select, insert, update, delete on table public.leads to authenticated;
drop policy if exists leads_trainer on public.leads;
create policy leads_trainer on public.leads for all to authenticated
  using ((select public.is_trainer())) with check ((select public.is_trainer()));
-- połączone aplikacje (sekcja 33) tylko czytają — także tę tabelę
drop trigger if exists zz_block_oauth_writes on public.leads;
create trigger zz_block_oauth_writes before insert or update or delete on public.leads
  for each row execute function public.block_oauth_writes();

create or replace function public.submit_lead(
  p_name text,
  p_email text default null,
  p_phone text default null,
  p_goal text default null,
  p_message text default null,
  p_source text default 'strona'
) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_goal text := nullif(btrim(coalesce(p_goal, '')), '');
  v_msg text := nullif(btrim(coalesce(p_message, '')), '');
  v_src text := case when p_source in ('strona', 'polecenie', 'instagram') then p_source else 'strona' end;
begin
  -- walidacja: imię + (e-mail albo telefon), długości pól
  if char_length(v_name) < 1 or char_length(v_name) > 120 then return false; end if;
  if v_email is not null and (char_length(v_email) > 200 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then v_email := null; end if;
  if v_phone is not null and (char_length(v_phone) > 40 or char_length(v_digits) not between 7 and 15) then v_phone := null; v_digits := ''; end if;
  if v_email is null and v_phone is null then return false; end if;
  if coalesce(char_length(v_goal), 0) > 200 or coalesce(char_length(v_msg), 0) > 2000 then return false; end if;

  -- limity (jedna wysyłka naraz, żeby równoległe zgłoszenia nie ominęły licznika)
  perform pg_advisory_xact_lock(hashtext('public.submit_lead'));
  if (select count(*) from leads where created_at > now() - interval '1 day' and source <> 'reczne') >= 200 then
    return false;
  end if;
  if (select count(*) from leads
      where created_at > now() - interval '1 day'
        and ((v_email is not null and lower(email) = v_email)
             or (v_digits <> '' and regexp_replace(coalesce(phone, ''), '\D', '', 'g') = v_digits))) >= 5 then
    return false;
  end if;

  insert into leads (name, email, phone, goal, message, source, status)
  values (v_name, v_email, v_phone, v_goal, v_msg, v_src, 'nowe');
  return true;
exception when others then
  return false; -- bez szczegółów błędu dla strony
end $$;
revoke all on function public.submit_lead(text, text, text, text, text, text) from public;
grant execute on function public.submit_lead(text, text, text, text, text, text) to anon, authenticated;
notify pgrst, 'reload schema';

-- 44. Powód zakończenia współpracy tylko dla trenera. Pole endReason było zapisywane w danych klienta
--     (clients.data), które czyta też podopieczny. Teraz trzymamy je w trainer_notes.data.endReason (sekcja 15,
--     dostęp tylko trener). a) przeniesienie starych zapisów, b) strażnik: endReason wpisane do danych klienta
--     (np. starsza wersja aplikacji) trafia do notatek trenera i znika z clients.data. Można uruchomić ponownie.
-- ============================================================================================================
do $$
begin
  if to_regclass('public.trainer_notes') is null then
    raise exception 'Brak tabeli trainer_notes. Najpierw uruchom sekcję 15.';
  end if;
  insert into public.trainer_notes (id, client_id, data, updated_at)
  select c.id, c.id, jsonb_build_object('id', c.id, 'clientId', c.id, 'endReason', left(c.data ->> 'endReason', 200)), now()
  from public.clients c
  where nullif(btrim(c.data ->> 'endReason'), '') is not null
  on conflict (id) do update
    set data = public.trainer_notes.data || jsonb_build_object('endReason', excluded.data -> 'endReason'),
        updated_at = now()
    where public.trainer_notes.data ->> 'endReason' is null;
  perform set_config('fitowa.rpc', '1', true); -- strażnicy z sekcji 11–27 przepuszczają tę jedną zmianę
  update public.clients set data = data - 'endReason', updated_at = now() where data ? 'endReason';
end $$;

create or replace function public.guard_client_end_reason() returns trigger
language plpgsql set search_path = public as $$
declare r text := nullif(btrim(coalesce(new.data ->> 'endReason', '')), '');
begin
  if not (new.data ? 'endReason') then return new; end if;
  if r is not null and (select public.is_trainer()) then
    insert into trainer_notes (id, client_id, data, updated_at)
    values (new.id, new.id, jsonb_build_object('id', new.id, 'clientId', new.id, 'endReason', left(r, 200)), now())
    on conflict (id) do update
      set data = trainer_notes.data || jsonb_build_object('endReason', left(r, 200)), updated_at = now();
  end if;
  new.data := new.data - 'endReason';
  return new;
end $$;
revoke all on function public.guard_client_end_reason() from public, anon;
drop trigger if exists guard_client_end_reason on public.clients;
create trigger guard_client_end_reason before insert or update on public.clients
  for each row execute function public.guard_client_end_reason();
notify pgrst, 'reload schema';

-- ============================================================================================================
-- 47. Pilna wiadomość od podopiecznego (ból, odwołanie dziś). W wiadomości (clients.data.inbox[]) pole
--     "urgent": true. a) add_client_note przepuszcza flagę, ale najwyżej 3 pilne w ciągu 7 dni od jednej osoby
--     (po limicie wiadomość zapisuje się jako zwykła z dopiskiem, tak jak liczy aplikacja: lib/urgent.ts);
--     b) powiadomienie push do trenera z dopiskiem „Pilne” w tytule. Treść funkcji jak w sekcji 29 (ostatnia
--     wersja add_client_note) i sekcji 20 (push_on_clients) + zmiany oznaczone „sekcja 47”. Można uruchomić ponownie.
-- ============================================================================================================
create or replace function public.add_client_note(p_client_id text, p_note jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  txt text := left(coalesce(p_note ->> 'text', ''), 2000);
  r jsonb := p_note -> 'ref';
  ref jsonb;
  med jsonb := '[]'::jsonb;
  m jsonb;
  auto boolean := false;
  urg boolean := false;
begin
  perform set_config('fitowa.rpc', '1', true); -- zapis przez funkcję podopiecznego (patrz guard_client_owned)
  if not (is_trainer() or p_client_id in (select my_client_ids())) then raise exception 'Brak dostępu'; end if;
  -- załączniki: zdjęcie / wideo / głos, tylko pliki z folderu tego podopiecznego (albo z pamięci przeglądarki)
  if jsonb_typeof(p_note -> 'media') = 'array' then
    if jsonb_array_length(p_note -> 'media') > 4 then raise exception 'Najwyżej 4 załączniki'; end if;
    for m in select x from jsonb_array_elements(p_note -> 'media') x loop
      if jsonb_typeof(m) <> 'object' or coalesce(m ->> 'kind', '') not in ('image', 'video', 'audio') then raise exception 'Zły załącznik'; end if;
      if length(coalesce(m ->> 'ref', '')) > 300 or (m ->> 'ref') like '%..%'
         or not ((m ->> 'ref') like 'sb:' || p_client_id || '/%' or (m ->> 'ref') like 'idb:%') then raise exception 'Zły plik załącznika'; end if;
      med := med || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
        'kind', m ->> 'kind', 'ref', m ->> 'ref', 'mime', left(m ->> 'mime', 80),
        'dur', case when jsonb_typeof(m -> 'dur') = 'number' and (m ->> 'dur')::numeric between 0 and 3600 then round((m ->> 'dur')::numeric, 1) end)));
    end loop;
  end if;
  if length(trim(txt)) = 0 then
    if jsonb_array_length(med) = 0 then raise exception 'Pusta notatka'; end if;
    txt := case med -> 0 ->> 'kind' when 'audio' then 'Wiadomość głosowa' when 'video' then 'Nagranie wideo' else 'Zdjęcie' end;
    auto := true;
  end if;
  -- kontekst: trening / ćwiczenie
  if jsonb_typeof(r) = 'object' then
    ref := jsonb_strip_nulls(jsonb_build_object(
      'sessionId', left(r ->> 'sessionId', 40),
      'exIndex', case when jsonb_typeof(r -> 'exIndex') = 'number' and (r ->> 'exIndex')::numeric between 0 and 200 then (r ->> 'exIndex')::numeric::int end,
      'exName', left(r ->> 'exName', 120),
      'workout', left(r ->> 'workout', 120),
      'date', case when (r ->> 'date') ~ '^\d{4}-\d{2}-\d{2}$' then r ->> 'date' end));
    if ref = '{}'::jsonb then ref := null; end if;
  end if;
  -- sekcja 47: pilna — tylko od podopiecznego, najwyżej 3 w ciągu 7 dni
  if (p_note -> 'urgent') = 'true'::jsonb and not is_trainer() then
    if (select count(*) from clients c, jsonb_array_elements(case when jsonb_typeof(c.data -> 'inbox') = 'array' then c.data -> 'inbox' else '[]'::jsonb end) n
        where c.id = p_client_id and (n -> 'urgent') = 'true'::jsonb
          and (n ->> 'at') ~ '^\d{4}-\d{2}-\d{2}' and (n ->> 'at')::timestamptz > now() - interval '7 days') < 3 then
      urg := true;
    elsif position('limit 3 pilnych' in txt) = 0 then
      txt := left(txt || E'\n\n(Oznaczone jako pilne, ale limit 3 pilnych na tydzień już wykorzystany.)', 2000);
      auto := false;
    end if;
  end if;
  -- fitowa-dedupe: ta sama wiadomość wysłana ponownie
  if coalesce(p_note ->> 'id', '') <> '' and exists (select 1 from clients c, jsonb_array_elements(coalesce(c.data -> 'inbox', '[]'::jsonb)) n where c.id = p_client_id and n ->> 'id' = left(p_note ->> 'id', 40)) then return; end if;
  update clients
  set data = jsonb_set(data, '{inbox}',
        coalesce((select jsonb_agg(n) from (select n from jsonb_array_elements(coalesce(data -> 'inbox', '[]'::jsonb)) n offset greatest(0, jsonb_array_length(coalesce(data -> 'inbox', '[]'::jsonb)) - 199)) t), '[]'::jsonb)
        || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
             'id', left(coalesce(p_note ->> 'id', md5(random()::text)), 40), 'at', now(), 'text', txt,
             'sessionId', left(coalesce(p_note ->> 'sessionId', ref ->> 'sessionId'), 40),
             'ref', ref,
             'media', case when jsonb_array_length(med) > 0 then med end,
             'textAuto', case when auto then true end,
             'urgent', case when urg then true end)))),
      updated_at = now()
  where id = p_client_id;
  -- sekcja 29: trener na urlopie — automatyczna odpowiedź (raz dziennie)
  if not is_trainer() then perform trainer_vacation_autoreply(p_client_id); end if;
end $$;
revoke all on function public.add_client_note from public, anon;
grant execute on function public.add_client_note to authenticated;

-- push do trenera: pilna wiadomość z „Pilne” w tytule i osobnym znacznikiem (nie zlewa się ze zwykłymi)
create or replace function public.push_on_clients() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record; x jsonb; trainer boolean := is_trainer();
begin
  if (select count(*) from new_rows) > 20 then return null; end if; -- import / przywracanie kopii — bez powiadomień
  for r in select n.id, n.data nd, o.data od from new_rows n join old_rows o on o.id = n.id loop
    if not trainer then
      for x in select e from jsonb_array_elements(case when jsonb_typeof(r.nd -> 'inbox') = 'array' then r.nd -> 'inbox' else '[]'::jsonb end) e
               where not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(r.od -> 'inbox') = 'array' then r.od -> 'inbox' else '[]'::jsonb end) f where f ->> 'id' = e ->> 'id')
      loop
        if (x -> 'urgent') = 'true'::jsonb then -- sekcja 47
          perform push_send('trainer', r.id, 'Pilne: ' || push_first_name(r.id), x ->> 'text', '/app/?c=' || r.id || '&t=Przegląd', 'urgent-' || r.id);
        else
          perform push_send('trainer', r.id, 'Wiadomość: ' || push_first_name(r.id), x ->> 'text', '/app/?c=' || r.id || '&t=Przegląd', 'inbox-' || r.id);
        end if;
      end loop;
      if r.nd #>> '{intake,updatedAt}' is distinct from r.od #>> '{intake,updatedAt}' and r.nd ? 'intake' then
        perform push_send('trainer', r.id, 'Ankieta: ' || push_first_name(r.id),
          case when r.od ? 'intake' then 'Zaktualizowana ankieta' else 'Nowa ankieta do przejrzenia' end,
          '/app/?c=' || r.id || '&t=Profil', 'intake-' || r.id, 'intake');
      end if;
      for x in select e from jsonb_array_elements(case when jsonb_typeof(r.nd -> 'weeklyReports') = 'array' then r.nd -> 'weeklyReports' else '[]'::jsonb end) e
               where not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(r.od -> 'weeklyReports') = 'array' then r.od -> 'weeklyReports' else '[]'::jsonb end) f where f ->> 'id' = e ->> 'id')
      loop
        perform push_send('trainer', r.id, 'Raport tygodniowy: ' || push_first_name(r.id), coalesce(left(x ->> 'comment', 140), 'Tydzień od ' || push_dm(x ->> 'week')),
          '/app/?c=' || r.id || '&t=Przegląd', 'report-' || r.id);
      end loop;
    else
      for x in select e from jsonb_array_elements(case when jsonb_typeof(r.nd -> 'replies') = 'array' then r.nd -> 'replies' else '[]'::jsonb end) e
               where not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(r.od -> 'replies') = 'array' then r.od -> 'replies' else '[]'::jsonb end) f where f ->> 'id' = e ->> 'id')
      loop
        perform push_send('client', r.id, 'Odpowiedź od trenera', x ->> 'text', '/app/', 'reply');
      end loop;
    end if;
  end loop;
  return null;
exception when others then
  raise warning 'push_on_clients: %', sqlerrm;
  return null;
end $$;
revoke execute on function public.push_on_clients() from public, anon, authenticated;
-- ============================================================================================================

-- 48. Zgoda „Publikacja moich wyników przez trenera” (grafika z rekordem na Instagram): nowy rodzaj zgody
--     'publish' w clients.data.consents. Zapis jak pozostałe zgody: tylko przez save_consent i tylko przez
--     SAMEGO podopiecznego (sekcja 24), daty ustawia baza. Ta sekcja tylko dopuszcza nowy rodzaj zgody.
--     Profil trenera (trainer_profile.data) dostaje nowe pola: instagram, monthGoals (cele miesiąca),
--     travel (czasy dojazdu między miejscami) — bez zmian w bazie (data jsonb). Można uruchomić ponownie.
create or replace function public.save_consent(p_client_id text, p_kind text, p_entry jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  cid text := p_entry ->> 'id';
  turn_on boolean;
  old_e jsonb;
  ts text := to_jsonb(now()) #>> '{}';
begin
  if p_client_id is null or p_client_id not in (select my_client_ids()) then raise exception 'Brak dostępu'; end if;
  if p_kind is distinct from 'consents' then raise exception 'Nieznany rodzaj wpisu: %', p_kind; end if;
  if jsonb_typeof(p_entry) is distinct from 'object' or coalesce(cid, '') not in ('health', 'media', 'publish', 'erasure')
     or jsonb_typeof(p_entry -> 'on') is distinct from 'boolean' then raise exception 'Nieprawidłowa zgoda'; end if;
  turn_on := (p_entry ->> 'on')::boolean;
  perform set_config('fitowa.rpc', '1', true); -- zapis przez funkcję podopiecznego (patrz guard_client_owned / guard_client_consents)
  select x into old_e from clients c,
    jsonb_array_elements(case when jsonb_typeof(c.data -> 'consents') = 'array' then c.data -> 'consents' else '[]'::jsonb end) x
  where c.id = p_client_id and x ->> 'id' = cid limit 1;
  if old_e is not null and (old_e ->> 'on') = turn_on::text then return; end if; -- bez zmiany — data zostaje
  update clients
  set data = jsonb_set(data, '{consents}',
        coalesce((select jsonb_agg(x) from jsonb_array_elements(case when jsonb_typeof(data -> 'consents') = 'array' then data -> 'consents' else '[]'::jsonb end) x
                  where x ->> 'id' is distinct from cid), '[]'::jsonb)
        || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
             'id', cid, 'on', turn_on, 'at', ts,
             'givenAt', case when turn_on then ts else old_e ->> 'givenAt' end,
             'withdrawnAt', case when turn_on then old_e ->> 'withdrawnAt' else ts end,
             'v', case when jsonb_typeof(p_entry -> 'v') = 'number' then least(greatest((p_entry ->> 'v')::numeric, 0), 1000)::int end,
             -- historia zmian (dowód zgody, art. 7 ust. 1) — 20 ostatnich
             'log', coalesce((select jsonb_agg(l order by ord) from (
                      select l, ord from jsonb_array_elements(case when jsonb_typeof(old_e -> 'log') = 'array' then old_e -> 'log' else '[]'::jsonb end)
                        with ordinality h(l, ord) order by ord desc limit 19) s), '[]'::jsonb)
                    || jsonb_build_array(jsonb_build_object('on', turn_on, 'at', ts)))))),
      updated_at = now()
  where id = p_client_id;
end $$;
revoke all on function public.save_consent from public, anon;
grant execute on function public.save_consent to authenticated;
-- ============================================================================================================
-- 50. Cykl menstruacyjny (dobrowolnie, aplikacja podopiecznej → Ustawienia → „Cykl miesiączkowy”). Dane o zdrowiu
--     (art. 9 RODO), dlatego OSOBNA tabela, nie clients.data (które czyta trener):
--     a) client_cycle: jeden wiersz na podopieczną (data = {starts, periodDays, symptoms}, share = zgoda
--        „Pokaż trenerowi”). Czyta, zapisuje i usuwa wyłącznie sama podopieczna (my_client_ids). Trener NIE ma
--        dostępu do tabeli (brak reguły trainer_all).
--     b) cycle_for_trainer(id): trener dostaje tylko daty początku i długość miesiączki (z nich aplikacja liczy
--        fazę i dzień cyklu), i tylko gdy share = true. Objawy nie wychodzą do trenera.
--     c) Wyłączenie śledzenia usuwa wiersz; usunięcie klienta usuwa go kaskadowo.
--     Reguła trenera „w fazie lutealnej −10%” to zwykłe pole clients.data.cycleRule (bez zmian w bazie).
--     Można uruchomić ponownie.
-- ============================================================================================================
create table if not exists public.client_cycle (
  client_id text primary key references public.clients(id) on delete cascade,
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and pg_column_size(data) < 32768),
  share boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.client_cycle enable row level security;
drop policy if exists trainer_all on public.client_cycle;
drop policy if exists own_cycle on public.client_cycle;
create policy own_cycle on public.client_cycle for all to authenticated
  using (client_id in (select public.my_client_ids()))
  with check (client_id in (select public.my_client_ids()));
revoke all on public.client_cycle from anon, authenticated;
grant select, insert, update, delete on public.client_cycle to authenticated;

create or replace function public.cycle_for_trainer(p_client_id text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object(
           'starts', case when jsonb_typeof(c.data -> 'starts') = 'array' then c.data -> 'starts' else '[]'::jsonb end,
           'periodDays', c.data -> 'periodDays',
           'share', true))
  from client_cycle c
  where c.client_id = p_client_id and c.share and (select public.is_trainer());
$$;
revoke all on function public.cycle_for_trainer(text) from public, anon;
grant execute on function public.cycle_for_trainer(text) to authenticated;
notify pgrst, 'reload schema';

-- ============================================================================================================
-- 49. Współpracownicy (asystent, specjalista), tydzień próbny (gość z kodem) i logowanie dwuetapowe trenera (MFA).
--     Można uruchomić ponownie. Wymaga sekcji 3, 6, 15, 33 i 43 (my_client_ids, trainers, trainer_notes, block_oauth_writes).
--
--     a) MFA (TOTP): is_trainer() = wiersz w trainers ORAZ (sesja aal2 ALBO konto bez potwierdzonego czynnika).
--        Trener bez MFA działa jak dotąd. Trener z włączonym MFA, ale zalogowany tylko hasłem (aal1), nie dostaje
--        żadnych danych, także przez API. Sekcja 6 (jeden trener) bez zmian: claim_trainer i trainers nietknięte.
--        UWAGA: tokeny połączonych aplikacji (sekcja 33, Claude) muszą mieć aal2, gdy trener ma MFA.
--        Utrata telefonu: Supabase → Authentication → Users → konto → usuń czynnik MFA.
--     b) Współpracownik (public.staff) NIE jest trenerem: rola asystent | specjalista, uprawnienia perms jsonb
--        {obszar: none | view | edit} przycinane w bazie do roli (staff_norm_perms), status aktywny | wstrzymany.
--        Konto łączy się po POTWIERDZONYM e-mailu (jak podopieczny, sekcja 3). Asystent: wszyscy podopieczni.
--        Specjalista: tylko podgląd i tylko podopieczni, którzy sami się zgodzili (staff_client_access, zgodę
--        zapisuje wyłącznie podopieczny przez client_staff_decide; zakres = obszary z chwili prośby).
--     c) Odczyt: współpracownik NIE czyta bezpośrednio tabel z danymi mieszanymi (clients, sessions, locations,
--        trainer_notes) — dostaje okrojoną kopię z staff_snapshot() (pola według obszarów, jak lib/staffPerms.ts).
--        Bezpośrednio (RLS): wizyty (kalendarz), plany (plany), biblioteka ćwiczeń (plany; bez usuwania).
--        Płatności: tylko lista payments przez staff_save_payments. Pliki w Storage: tylko te, do których odnośnik
--        jest w danych widocznych dla współpracownika (staff_can_read_object).
--     d) „Ostatnie zmiany”: staff_log zapisują wyzwalacze bazy (współpracownik nie dopisze ani nie usunie wpisu).
--     e) Notatki specjalisty dla trenera: staff_notes (dodaje współpracownik z dostępem do podopiecznego, czyta trener i autor).
--     f) Tydzień próbny: trial_passes (tylko trener, RLS). Gość bez konta używa wyłącznie funkcji z kodem
--        (trial_open / trial_send / trial_join): baza trzyma tylko skrót SHA-256 kodu (80 bitów losowości),
--        po terminie (domyślnie 7 dni) albo po zamknięciu przez trenera nie oddaje treningu ani rozmowy.
-- ============================================================================================================

-- a) MFA -------------------------------------------------------------------------------------------------------
create or replace function public.mfa_ok() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status::text = 'verified');
$$;
revoke all on function public.mfa_ok() from public, anon;
grant execute on function public.mfa_ok() to authenticated;

create or replace function public.is_trainer() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from trainers where user_id = auth.uid()) and public.mfa_ok();
$$;
revoke all on function public.is_trainer() from public, anon;
grant execute on function public.is_trainer() to authenticated;

-- b) Współpracownicy --------------------------------------------------------------------------------------------
create table if not exists public.staff (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  name text not null default '',
  role text not null,
  specialty text,
  perms jsonb not null default '{}'::jsonb,
  status text not null default 'aktywny',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists staff_email_key on public.staff (lower(email));
alter table public.staff drop constraint if exists staff_shape;
alter table public.staff add constraint staff_shape check (
  role in ('asystent', 'specjalista') and status in ('aktywny', 'wstrzymany')
  and char_length(email) between 3 and 200 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
  and char_length(name) <= 80 and coalesce(char_length(specialty), 0) <= 60 and jsonb_typeof(perms) = 'object');

create table if not exists public.staff_client_access (
  staff_id uuid not null references public.staff (id) on delete cascade,
  client_id text not null,
  areas text[] not null default '{}',
  status text not null default 'oczekuje',
  requested_at timestamptz not null default now(),
  decided_at timestamptz,
  primary key (staff_id, client_id)
);
alter table public.staff_client_access drop constraint if exists staff_client_access_shape;
alter table public.staff_client_access add constraint staff_client_access_shape check (
  status in ('oczekuje', 'zgoda', 'odrzucona', 'cofnieta')
  and areas <@ array['plans', 'health', 'body', 'nutrition']::text[] and char_length(client_id) <= 100);
create index if not exists staff_client_access_client_idx on public.staff_client_access (client_id);

create table if not exists public.staff_notes (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid references public.staff (id) on delete set null,
  author text not null default '',
  client_id text not null,
  text text not null,
  created_at timestamptz not null default now()
);
alter table public.staff_notes drop constraint if exists staff_notes_shape;
alter table public.staff_notes add constraint staff_notes_shape check (
  char_length(btrim(text)) between 1 and 4000 and char_length(author) <= 200 and char_length(client_id) <= 100);
create index if not exists staff_notes_client_idx on public.staff_notes (client_id, created_at desc);

create table if not exists public.staff_log (
  id bigint generated always as identity primary key,
  staff_id uuid not null references public.staff (id) on delete cascade,
  at timestamptz not null default now(),
  action text not null check (action in ('dodanie', 'zmiana', 'usunięcie')),
  kind text not null check (kind in ('wizyta', 'plan', 'płatności', 'ćwiczenie', 'notatka')),
  client_id text,
  label text check (char_length(label) <= 200)
);
create index if not exists staff_log_staff_idx on public.staff_log (staff_id, at desc);

-- Uprawnienia przycięte do roli (to samo co normalizePerms w lib/staffPerms.ts).
create or replace function public.staff_norm_perms(p_role text, p_perms jsonb) returns jsonb
language plpgsql immutable set search_path = public as $$
declare
  out jsonb := '{}'::jsonb;
  a text;
  v text;
  mx text;
begin
  foreach a in array array['calendar', 'payments', 'messages', 'plans', 'health', 'body', 'nutrition'] loop
    v := case when jsonb_typeof(p_perms) = 'object' then p_perms ->> a end;
    if v is null or v not in ('none', 'view', 'edit') then v := 'none'; end if;
    mx := case
      when p_role = 'asystent' then case when a in ('calendar', 'payments', 'plans') then 'edit' else 'view' end
      when p_role = 'specjalista' then case when a in ('plans', 'health', 'body', 'nutrition') then 'view' else 'none' end
      else 'none' end;
    if (case v when 'edit' then 2 when 'view' then 1 else 0 end) > (case mx when 'edit' then 2 when 'view' then 1 else 0 end) then v := mx; end if;
    out := out || jsonb_build_object(a, v);
  end loop;
  if p_role = 'asystent' then
    out := out || jsonb_build_object('body', case when out ->> 'plans' = 'none' then 'none' else 'view' end,
                                     'nutrition', case when out ->> 'plans' = 'none' then 'none' else 'view' end);
  end if;
  return out;
end $$;

-- Zapis współpracownika (tylko trener, przez RLS): e-mail małymi literami, uprawnienia przycięte, e-mail bez zmian
-- po utworzeniu (zgody podopiecznych są przypięte do osoby), nie adres trenera ani podopiecznego.
create or replace function public.staff_norm() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    new.id := old.id;
    new.email := old.email;
    new.created_at := old.created_at;
    -- zmiana roli: dotychczasowe prośby i zgody przestają obowiązywać
    if new.role is distinct from old.role then delete from staff_client_access where staff_id = old.id; end if;
  else
    new.email := lower(btrim(new.email));
    if exists (select 1 from trainers t join auth.users u on u.id = t.user_id where lower(u.email) = new.email) then
      raise exception 'To adres trenera. Współpracownik musi mieć własne konto.' using errcode = '22023';
    end if;
    if exists (select 1 from clients c where lower(c.email) = new.email) then
      raise exception 'Ten adres ma podopieczny. Współpracownik potrzebuje innego adresu.' using errcode = '22023';
    end if;
  end if;
  new.name := left(btrim(coalesce(new.name, '')), 80);
  new.specialty := nullif(left(btrim(coalesce(new.specialty, '')), 60), '');
  new.perms := staff_norm_perms(new.role, new.perms);
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.staff_norm() from public, anon, authenticated;
drop trigger if exists staff_norm on public.staff;
create trigger staff_norm before insert or update on public.staff for each row execute function public.staff_norm();

-- Zalogowany współpracownik (aktywny, potwierdzony e-mail, nie trener, MFA jak u trenera). Brak = wiersz z nullami.
create or replace function public.staff_me() returns public.staff
language sql stable security definer set search_path = public as $$
  select s.* from staff s
  join auth.users u on u.id = auth.uid()
  where u.email_confirmed_at is not null
    and lower(s.email) = lower(u.email)
    and s.status = 'aktywny'
    and not exists (select 1 from trainers t where t.user_id = auth.uid())
    and public.mfa_ok()
  limit 1;
$$;

-- Szybki filtr w regułach: (select public.is_staff()) liczy się raz na zapytanie, więc zapytania trenera
-- i podopiecznych nie wywołują has_staff_perm dla każdego wiersza.
create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select (public.staff_me()).id is not null;
$$;

-- Czy zalogowany współpracownik ma poziom p_level ('view' | 'edit') w obszarze u podopiecznego.
-- Asystent: wszyscy podopieczni. Specjalista: tylko 'view' i tylko ze zgodą podopiecznego na ten obszar;
-- bez p_client_id (np. biblioteka ćwiczeń): gdy choć jeden podopieczny zgodził się na ten obszar.
create or replace function public.has_staff_perm(p_area text, p_level text, p_client_id text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  me staff := staff_me();
  need int := case p_level when 'view' then 1 when 'edit' then 2 end;
  have int;
begin
  if me.id is null or need is null then return false; end if;
  have := case me.perms ->> p_area when 'edit' then 2 when 'view' then 1 else 0 end;
  if have < need then return false; end if;
  if me.role = 'asystent' then return true; end if;
  if need > 1 then return false; end if;
  return exists (select 1 from staff_client_access a
                 where a.staff_id = me.id and a.status = 'zgoda' and p_area = any (a.areas)
                   and (p_client_id is null or a.client_id = p_client_id));
end $$;

-- Czy współpracownik w ogóle widzi tego podopiecznego (notatki dla trenera).
create or replace function public.has_staff_client(p_client_id text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare me staff := staff_me();
begin
  if me.id is null or p_client_id is null or not exists (select 1 from clients where id = p_client_id) then return false; end if;
  if me.role = 'asystent' then return true; end if;
  return exists (select 1 from staff_client_access a where a.staff_id = me.id and a.client_id = p_client_id
                   and a.status = 'zgoda' and cardinality(a.areas) > 0);
end $$;

-- Rola zalogowanego konta (ekran startowy aplikacji): trainer | trainer_mfa | staff | staff_mfa | staff_paused | client | none.
create or replace function public.account_role() returns text
language plpgsql stable security definer set search_path = public as $$
declare st text;
begin
  if auth.uid() is null then return 'none'; end if;
  if exists (select 1 from trainers where user_id = auth.uid()) then
    return case when mfa_ok() then 'trainer' else 'trainer_mfa' end;
  end if;
  select s.status into st from staff s join auth.users u on u.id = auth.uid()
  where u.email_confirmed_at is not null and lower(s.email) = lower(u.email) limit 1;
  if st is not null then
    if st <> 'aktywny' then return 'staff_paused'; end if;
    return case when mfa_ok() then 'staff' else 'staff_mfa' end;
  end if;
  if exists (select 1 from my_client_ids()) then return 'client'; end if;
  return 'none';
end $$;

-- Pola profilu podopiecznego według obszaru (te same listy co STAFF_FIELDS w lib/staffPerms.ts — pilnuje test).
create or replace function public.staff_fields(p_area text) returns text[]
language sql immutable set search_path = public as $$
  select case p_area
    when 'base' then array['id', 'name', 'status', 'goal', 'level', 'sport', 'position', 'height', 'dominant', 'experience', 'daysPerWeek', 'targetDate', 'startDate', 'createdAt', 'locationId']
    when 'calendar' then array['phone', 'email', 'absences']
    when 'payments' then array['billing', 'singleRate', 'pairRate', 'subRate', 'pkgSize', 'pkgPrice', 'payments', 'noShowCharges', 'source', 'endedAt']
    when 'messages' then array['inbox', 'replies']
    when 'plans' then array['habits', 'habitLog', 'exNotes', 'comeback', 'run', 'monitoring', 'materials', 'weeklyReport', 'reportQuestions', 'checkinDaily', 'absences']
    when 'health' then array['injuries', 'injuryLog', 'checkins', 'intake']
    when 'body' then array['measurements', 'selfMeasurements', 'tests', 'progressPhotos', 'weeklyReports']
    when 'nutrition' then array['dayLog', 'targets']
    -- notatki trenera (trainer_notes) w obszarze „Zdrowie i notatki”
    when 'notes_asystent' then array['id', 'clientId', 'health', 'notes', 'visits']
    when 'notes_specjalista' then array['id', 'clientId', 'health']
    else array[]::text[] end;
$$;

create or replace function public.jsonb_pick(p jsonb, keys text[]) returns jsonb
language sql immutable set search_path = public as $$
  select coalesce(jsonb_object_agg(k, p -> k), '{}'::jsonb) from unnest(keys) k where p ? k;
$$;

-- Profil podopiecznego okrojony do obszarów zalogowanego współpracownika.
create or replace function public.staff_client_view(p_data jsonb, p_client_id text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  out jsonb := '{"payments": [], "measurements": [], "tests": [], "injuryLog": [], "checkins": []}'::jsonb || jsonb_pick(p_data, staff_fields('base'));
  a text;
begin
  foreach a in array array['calendar', 'payments', 'messages', 'plans', 'health', 'body', 'nutrition'] loop
    if has_staff_perm(a, 'view', p_client_id) then out := out || jsonb_pick(p_data, staff_fields(a)); end if;
  end loop;
  return out || jsonb_build_object('id', p_client_id);
end $$;

-- Wszystko, co widzi zalogowany współpracownik (jedno zapytanie przy starcie i odświeżeniu panelu).
create or replace function public.staff_snapshot() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me staff := staff_me();
  vis text[];
  money boolean;
begin
  if me.id is null then raise exception 'Brak dostępu' using errcode = '42501'; end if;
  select coalesce(array_agg(c.id), '{}') into vis from clients c
  where me.role = 'asystent'
     or exists (select 1 from staff_client_access a where a.staff_id = me.id and a.client_id = c.id and a.status = 'zgoda' and cardinality(a.areas) > 0);
  money := has_staff_perm('payments', 'view', null);
  return jsonb_build_object(
    'me', jsonb_build_object('id', me.id, 'email', me.email, 'name', me.name, 'role', me.role, 'specialty', me.specialty,
                             'perms', me.perms, 'status', me.status, 'createdAt', me.created_at),
    'clients', coalesce((select jsonb_agg(staff_client_view(c.data, c.id) order by c.id) from clients c where c.id = any (vis)), '[]'::jsonb),
    'plans', coalesce((select jsonb_agg(p.data order by p.id) from plans p
                       where case when me.role = 'asystent' then has_staff_perm('plans', 'view', null)
                                  else p.client_id = any (vis) and has_staff_perm('plans', 'view', p.client_id) end), '[]'::jsonb),
    'sessions', coalesce((select jsonb_agg(case when has_staff_perm('payments', 'view', s.client_id) then s.data
                                                else s.data - 'clubRate' - 'paymentId' end order by s.id)
                          from sessions s where s.client_id = any (vis)
                            and (has_staff_perm('plans', 'view', s.client_id) or has_staff_perm('calendar', 'view', s.client_id))), '[]'::jsonb),
    'appointments', coalesce((select jsonb_agg(x.data order by x.id) from appointments x
                              where x.client_id = any (vis) and has_staff_perm('calendar', 'view', x.client_id)), '[]'::jsonb),
    'library', case when has_staff_perm('plans', 'view', null) then coalesce((select jsonb_agg(l.data order by l.id) from library l), '[]'::jsonb) else '[]'::jsonb end,
    'locations', coalesce((select jsonb_agg(case when money then l.data else (l.data - 'clubRate') || '{"payouts": []}'::jsonb end order by l.id) from locations l), '[]'::jsonb),
    'trainer_notes', coalesce((select jsonb_agg(jsonb_pick(n.data, staff_fields('notes_' || me.role)) order by n.id) from trainer_notes n
                               where n.client_id = any (vis) and has_staff_perm('health', 'view', n.client_id)), '[]'::jsonb),
    'access', coalesce((select jsonb_agg(jsonb_build_object('staffId', a.staff_id, 'clientId', a.client_id, 'areas', to_jsonb(a.areas),
                                                            'status', a.status, 'requestedAt', a.requested_at, 'decidedAt', a.decided_at))
                        from staff_client_access a where a.staff_id = me.id), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'staffId', n.staff_id, 'author', n.author, 'clientId', n.client_id,
                                                           'text', n.text, 'at', n.created_at) order by n.created_at desc)
                       from (select * from staff_notes where staff_id = me.id order by created_at desc limit 300) n), '[]'::jsonb));
end $$;

-- Płatności podopiecznego (asystent z edycją płatności): zmienia się tylko lista payments, nic innego w profilu.
create or replace function public.staff_save_payments(p_client_id text, p_payments jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not has_staff_perm('payments', 'edit', p_client_id) then raise exception 'Brak dostępu' using errcode = '42501'; end if;
  if jsonb_typeof(p_payments) is distinct from 'array' or jsonb_array_length(p_payments) > 1000 then raise exception 'Nieprawidłowe płatności'; end if;
  if exists (select 1 from jsonb_array_elements(p_payments) p
             where jsonb_typeof(p) <> 'object' or coalesce(p ->> 'id', '') = '' or char_length(p ->> 'id') > 64
                or coalesce(p ->> 'date', '') !~ '^\d{4}-\d{2}-\d{2}$' or jsonb_typeof(p -> 'amount') is distinct from 'number'
                or abs((p ->> 'amount')::numeric) > 100000 or coalesce(p ->> 'status', '') not in ('due', 'paid')
                or coalesce(p ->> 'type', '') not in ('pakiet', 'abonament', 'pojedyncza', 'inna') or char_length(p::text) > 2000) then
    raise exception 'Nieprawidłowe płatności';
  end if;
  update clients set data = jsonb_set(data, '{payments}', p_payments), updated_at = now() where id = p_client_id;
  if not found then raise exception 'Brak podopiecznego'; end if;
  insert into staff_log (staff_id, action, kind, client_id) values ((staff_me()).id, 'zmiana', 'płatności', p_client_id);
end $$;

-- Pliki w Storage: współpracownik czyta plik tylko wtedy, gdy odnośnik do niego jest w danych, które widzi
-- (zdjęcia sylwetki: pomiary; zrzuty posiłków: żywienie; pliki ankiety: zdrowie; załączniki: wiadomości; nagrania serii: plany).
create or replace function public.staff_can_read_object(p_bucket text, p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  cid text := split_part(coalesce(p_name, ''), '/', 1);
  ref text := '"sb:' || coalesce(p_name, '') || '"';
  d jsonb;
begin
  if (staff_me()).id is null or coalesce(p_name, '') = '' or p_name like '%..%' or strpos(p_name, '"') > 0 then return false; end if;
  select data into d from clients where id = cid;
  if d is null then return false; end if;
  if (has_staff_perm('messages', 'view', cid)
      and strpos(coalesce(d -> 'inbox', '[]'::jsonb)::text || coalesce(d -> 'replies', '[]'::jsonb)::text, ref) > 0) then return true; end if;
  if p_bucket = 'client-files' then
    return (has_staff_perm('body', 'view', cid) and strpos(coalesce(d -> 'progressPhotos', '[]'::jsonb)::text, ref) > 0)
        or (has_staff_perm('nutrition', 'view', cid) and strpos(coalesce(d -> 'dayLog', '[]'::jsonb)::text, ref) > 0)
        or (has_staff_perm('health', 'view', cid) and strpos(coalesce(d -> 'intake', '{}'::jsonb)::text, ref) > 0);
  elsif p_bucket = 'set-videos' then
    return has_staff_perm('plans', 'view', cid) and exists (select 1 from sessions s where s.client_id = cid and strpos(s.data::text, ref) > 0);
  end if;
  return false;
end $$;

-- Prośba trenera o zgodę podopiecznego na dostęp specjalisty (zakres = obecne uprawnienia specjalisty).
-- Ponowna prośba (np. po poszerzeniu zakresu) wraca do „oczekuje” — wcześniejsza zgoda przestaje obowiązywać.
create or replace function public.staff_request_access(p_staff_id uuid, p_client_id text) returns void
language plpgsql security definer set search_path = public as $$
declare s staff; ar text[];
begin
  if not is_trainer() then raise exception 'Brak dostępu' using errcode = '42501'; end if;
  select * into s from staff where id = p_staff_id;
  if s.id is null or s.role <> 'specjalista' then raise exception 'To nie jest specjalista'; end if;
  if not exists (select 1 from clients where id = p_client_id) then raise exception 'Brak podopiecznego'; end if;
  select coalesce(array_agg(a), '{}') into ar from unnest(array['body', 'nutrition', 'plans', 'health']) a where s.perms ->> a in ('view', 'edit');
  if cardinality(ar) = 0 then raise exception 'Specjalista nie ma żadnego obszaru do podglądu'; end if;
  insert into staff_client_access (staff_id, client_id, areas, status, requested_at, decided_at)
  values (p_staff_id, p_client_id, ar, 'oczekuje', now(), null)
  on conflict (staff_id, client_id) do update set areas = excluded.areas, status = 'oczekuje', requested_at = now(), decided_at = null;
end $$;

-- Podopieczny: prośby specjalistów o dostęp do jego danych (imię, specjalizacja, obszary, stan).
create or replace function public.client_staff_requests() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('staffId', a.staff_id, 'clientId', a.client_id, 'name', s.name, 'specialty', s.specialty,
                                               'areas', to_jsonb(a.areas), 'status', a.status, 'requestedAt', a.requested_at,
                                               'decidedAt', a.decided_at, 'paused', s.status <> 'aktywny') order by a.requested_at desc), '[]'::jsonb)
  from staff_client_access a join staff s on s.id = a.staff_id
  where a.client_id in (select my_client_ids());
$$;

-- Podopieczny zgadza się (tylko na oczekującą prośbę) albo odmawia / cofa zgodę (w każdej chwili). Tylko on sam.
create or replace function public.client_staff_decide(p_staff_id uuid, p_accept boolean) returns text
language plpgsql security definer set search_path = public as $$
declare st text;
begin
  with u as (
    update staff_client_access a
    set status = case when p_accept then 'zgoda' when a.status = 'zgoda' then 'cofnieta' else 'odrzucona' end,
        decided_at = now()
    where a.staff_id = p_staff_id and a.client_id in (select my_client_ids())
      and ((p_accept and a.status = 'oczekuje') or (not p_accept and a.status in ('oczekuje', 'zgoda')))
    returning a.status)
  select max(u.status) into st from u;
  if st is null then raise exception 'Brak takiej prośby' using errcode = '42501'; end if;
  return st;
end $$;

-- Notatka współpracownika: autor i czas ustawia baza.
create or replace function public.staff_note_fill() returns trigger
language plpgsql security definer set search_path = public as $$
declare me staff := staff_me();
begin
  if me.id is null then raise exception 'Brak dostępu' using errcode = '42501'; end if;
  new.id := gen_random_uuid();
  new.staff_id := me.id;
  new.author := left(coalesce(nullif(btrim(me.name), ''), me.email) || coalesce(' · ' || me.specialty, ''), 200);
  new.text := left(btrim(new.text), 4000);
  new.created_at := now();
  return new;
end $$;
revoke all on function public.staff_note_fill() from public, anon, authenticated;
drop trigger if exists staff_note_fill on public.staff_notes;
create trigger staff_note_fill before insert on public.staff_notes for each row execute function public.staff_note_fill();

-- d) Dziennik zmian współpracownika (wizyty, plany, ćwiczenia, notatki).
create or replace function public.staff_log_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  me staff;
  d jsonb;
  k text := case tg_table_name when 'appointments' then 'wizyta' when 'plans' then 'plan' when 'library' then 'ćwiczenie' when 'staff_notes' then 'notatka' end;
begin
  if k is null or is_trainer() then return null; end if;
  me := staff_me();
  if me.id is null then return null; end if;
  if tg_op = 'DELETE' then d := to_jsonb(old); else d := to_jsonb(new); end if;
  if tg_table_name = 'staff_notes' then d := jsonb_build_object('clientId', d ->> 'client_id', 'name', left(d ->> 'text', 60));
  else d := d -> 'data'; end if;
  insert into staff_log (staff_id, action, kind, client_id, label)
  values (me.id, case tg_op when 'INSERT' then 'dodanie' when 'UPDATE' then 'zmiana' else 'usunięcie' end, k,
          left(d ->> 'clientId', 100),
          left(case when k = 'wizyta' then concat_ws(' ', d ->> 'date', d ->> 'time') else d ->> 'name' end, 200));
  delete from staff_log where staff_id = me.id and at < now() - interval '180 days';
  return null;
end $$;
revoke all on function public.staff_log_change() from public, anon, authenticated;
do $$
declare t text;
begin
  foreach t in array array['appointments', 'plans', 'library', 'staff_notes'] loop
    execute format('drop trigger if exists staff_log_change on public.%I', t);
    execute format('create trigger staff_log_change after insert or update or delete on public.%I for each row execute function public.staff_log_change()', t);
  end loop;
end $$;

-- Reguły dostępu: tabele współpracowników
alter table public.staff enable row level security;
alter table public.staff_client_access enable row level security;
alter table public.staff_notes enable row level security;
alter table public.staff_log enable row level security;
revoke all on public.staff, public.staff_client_access, public.staff_notes, public.staff_log from public, anon, authenticated;
grant select, insert, update, delete on public.staff to authenticated;
grant select, delete on public.staff_client_access to authenticated;
grant select, insert, delete on public.staff_notes to authenticated;
grant select on public.staff_log to authenticated;

drop policy if exists trainer_all on public.staff;
create policy trainer_all on public.staff for all to authenticated using ((select public.is_trainer())) with check ((select public.is_trainer()));

-- zgody: trener czyta i usuwa (cofnięcie dostępu), nie zapisuje — prośba tylko przez staff_request_access, zgoda tylko przez podopiecznego
drop policy if exists trainer_read on public.staff_client_access;
create policy trainer_read on public.staff_client_access for select to authenticated using ((select public.is_trainer()));
drop policy if exists trainer_delete on public.staff_client_access;
create policy trainer_delete on public.staff_client_access for delete to authenticated using ((select public.is_trainer()));
drop policy if exists staff_read on public.staff_client_access;
create policy staff_read on public.staff_client_access for select to authenticated using (staff_id = (select (public.staff_me()).id));
drop policy if exists client_read on public.staff_client_access;
create policy client_read on public.staff_client_access for select to authenticated using (client_id in (select public.my_client_ids()));

drop policy if exists trainer_read on public.staff_notes;
create policy trainer_read on public.staff_notes for select to authenticated using ((select public.is_trainer()));
drop policy if exists trainer_delete on public.staff_notes;
create policy trainer_delete on public.staff_notes for delete to authenticated using ((select public.is_trainer()));
drop policy if exists staff_own on public.staff_notes;
create policy staff_own on public.staff_notes for select to authenticated using (staff_id = (select (public.staff_me()).id));
drop policy if exists staff_insert on public.staff_notes;
create policy staff_insert on public.staff_notes for insert to authenticated
  with check ((select public.is_staff()) and public.has_staff_client(client_id));
drop policy if exists staff_delete on public.staff_notes;
create policy staff_delete on public.staff_notes for delete to authenticated using (staff_id = (select (public.staff_me()).id));

drop policy if exists trainer_read on public.staff_log;
create policy trainer_read on public.staff_log for select to authenticated using ((select public.is_trainer()));
drop policy if exists staff_own on public.staff_log;
create policy staff_own on public.staff_log for select to authenticated using (staff_id = (select (public.staff_me()).id));

-- Reguły dostępu: dane trenera rozszerzone o współpracownika (trainer_all i reguły podopiecznego bez zmian)
drop policy if exists staff_read on public.appointments;
create policy staff_read on public.appointments for select to authenticated using ((select public.is_staff()) and public.has_staff_perm('calendar', 'view', client_id));
drop policy if exists staff_insert on public.appointments;
create policy staff_insert on public.appointments for insert to authenticated with check ((select public.is_staff()) and public.has_staff_perm('calendar', 'edit', client_id));
drop policy if exists staff_update on public.appointments;
create policy staff_update on public.appointments for update to authenticated
  using ((select public.is_staff()) and public.has_staff_perm('calendar', 'edit', client_id)) with check ((select public.is_staff()) and public.has_staff_perm('calendar', 'edit', client_id));
drop policy if exists staff_delete on public.appointments;
create policy staff_delete on public.appointments for delete to authenticated using ((select public.is_staff()) and public.has_staff_perm('calendar', 'edit', client_id));

drop policy if exists staff_read on public.plans;
create policy staff_read on public.plans for select to authenticated using ((select public.is_staff()) and public.has_staff_perm('plans', 'view', client_id));
drop policy if exists staff_insert on public.plans;
create policy staff_insert on public.plans for insert to authenticated with check ((select public.is_staff()) and public.has_staff_perm('plans', 'edit', client_id));
drop policy if exists staff_update on public.plans;
create policy staff_update on public.plans for update to authenticated
  using ((select public.is_staff()) and public.has_staff_perm('plans', 'edit', client_id)) with check ((select public.is_staff()) and public.has_staff_perm('plans', 'edit', client_id));
drop policy if exists staff_delete on public.plans;
create policy staff_delete on public.plans for delete to authenticated using ((select public.is_staff()) and public.has_staff_perm('plans', 'edit', client_id));

drop policy if exists staff_read on public.library;
create policy staff_read on public.library for select to authenticated using ((select public.has_staff_perm('plans', 'view', null)));
drop policy if exists staff_insert on public.library;
create policy staff_insert on public.library for insert to authenticated with check ((select public.has_staff_perm('plans', 'edit', null)));
drop policy if exists staff_update on public.library;
create policy staff_update on public.library for update to authenticated
  using ((select public.has_staff_perm('plans', 'edit', null))) with check ((select public.has_staff_perm('plans', 'edit', null)));

drop policy if exists staff_read_files on storage.objects;
create policy staff_read_files on storage.objects for select to authenticated
  using (bucket_id in ('client-files', 'set-videos') and (select public.is_staff()) and public.staff_can_read_object(bucket_id, name));

-- f) Tydzień próbny ----------------------------------------------------------------------------------------------
create table if not exists public.trial_passes (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique,
  lead_id uuid,
  name text not null,
  email text,
  workout jsonb not null,
  messages jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  opened_at timestamptz,
  joined_at timestamptz,
  closed_at timestamptz
);
alter table public.trial_passes drop constraint if exists trial_passes_shape;
alter table public.trial_passes add constraint trial_passes_shape check (
  char_length(btrim(name)) between 1 and 120 and coalesce(char_length(email), 0) <= 200
  and jsonb_typeof(workout) = 'object' and jsonb_typeof(messages) = 'array' and jsonb_array_length(messages) <= 100
  and expires_at <= created_at + interval '15 days');
create index if not exists trial_passes_created_idx on public.trial_passes (created_at desc);
alter table public.trial_passes enable row level security;
revoke all on public.trial_passes from public, anon, authenticated;
grant select, update, delete on public.trial_passes to authenticated;
drop policy if exists trainer_all on public.trial_passes;
create policy trainer_all on public.trial_passes for all to authenticated using ((select public.is_trainer())) with check ((select public.is_trainer()));

-- Kod z linku: wielkie litery, bez spacji i myślników, O→0, I/L→1 (jak normalizeTrialCode w lib/trial.ts); skrót SHA-256.
create or replace function public.trial_code_hash(p_code text) returns text
language sql immutable set search_path = public as $$
  select case when t ~ '^[0-9A-HJKMNP-TV-Z]{16}$' then encode(sha256(convert_to(t, 'UTF8')), 'hex') end
  from (select translate(regexp_replace(upper(coalesce(p_code, '')), '[\s-]', '', 'g'), 'OIL', '011') t) x;
$$;

create or replace function public.trial_clean_workout(p jsonb) returns jsonb
language plpgsql immutable set search_path = public as $$
declare ex jsonb;
begin
  if jsonb_typeof(p) is distinct from 'object' or jsonb_typeof(p -> 'exercises') is distinct from 'array'
     or jsonb_array_length(p -> 'exercises') not between 1 and 12 then raise exception 'Nieprawidłowy trening próbny'; end if;
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'name', left(btrim(e ->> 'name'), 120),
           'dose', left(btrim(coalesce(e ->> 'dose', '')), 40),
           'video', case when (e ->> 'video') ~ '^https://[^\s"''<>]+$' and char_length(e ->> 'video') <= 500 then e ->> 'video' end,
           'cues', nullif(left(btrim(coalesce(e ->> 'cues', '')), 400), ''))) order by o)
    into ex
  from jsonb_array_elements(p -> 'exercises') with ordinality t(e, o)
  where jsonb_typeof(e) = 'object' and char_length(btrim(coalesce(e ->> 'name', ''))) > 0;
  if ex is null then raise exception 'Nieprawidłowy trening próbny'; end if;
  return jsonb_strip_nulls(jsonb_build_object('name', coalesce(nullif(left(btrim(coalesce(p ->> 'name', '')), 120), ''), 'Trening próbny'),
                                              'note', nullif(left(btrim(coalesce(p ->> 'note', '')), 500), ''), 'exercises', ex));
end $$;

-- Trener tworzy dostęp próbny. Zwraca kod RAZ (w bazie zostaje tylko skrót).
create or replace function public.trial_create(p_name text, p_email text, p_lead_id uuid, p_workout jsonb, p_days int default 7) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  alphabet text := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  b bytea := decode(replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), 'hex');
  idx int[] := array[0, 1, 2, 3, 4, 5, 7, 9, 10, 11, 12, 13, 14, 15, 16, 17]; -- bez bajtów wersji i wariantu UUID
  code text := '';
  i int;
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  r trial_passes;
begin
  if not is_trainer() then raise exception 'Brak dostępu' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 120 then raise exception 'Podaj imię gościa'; end if;
  if v_email is not null and (char_length(v_email) > 200 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then raise exception 'Sprawdź e-mail'; end if;
  foreach i in array idx loop code := code || substr(alphabet, (get_byte(b, i) & 31) + 1, 1); end loop;
  delete from trial_passes where expires_at < now() - interval '60 days';
  insert into trial_passes (code_hash, lead_id, name, email, workout, expires_at)
  values (trial_code_hash(code), p_lead_id, btrim(p_name), v_email, trial_clean_workout(p_workout),
          now() + make_interval(days => least(greatest(coalesce(p_days, 7), 1), 14)))
  returning * into r;
  return jsonb_build_object('id', r.id, 'code', code, 'createdAt', r.created_at, 'expiresAt', r.expires_at, 'workout', r.workout);
end $$;

-- Gość (bez logowania): trening, rozmowa i termin — tylko z ważnym kodem. Po terminie / zamknięciu: sam stan.
create or replace function public.trial_open(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r trial_passes; h text := trial_code_hash(p_code);
begin
  if h is null then return null; end if;
  select * into r from trial_passes where code_hash = h;
  if r.id is null then return null; end if;
  if r.closed_at is not null or r.expires_at <= now() then
    return jsonb_build_object('status', 'expired', 'name', r.name, 'expiresAt', r.expires_at);
  end if;
  if r.opened_at is null then update trial_passes set opened_at = now() where id = r.id; end if;
  return jsonb_build_object('status', 'active', 'name', r.name, 'workout', r.workout, 'messages', r.messages,
                            'createdAt', r.created_at, 'expiresAt', r.expires_at, 'joinedAt', r.joined_at,
                            'trainer', (select nullif(left(data ->> 'name', 80), '') from trainer_profile where id = 'me'));
end $$;

create or replace function public.trial_post(p_code text, p_text text, p_join boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r trial_passes;
  h text := trial_code_hash(p_code);
  txt text := left(btrim(coalesce(p_text, '')), 1000);
  m jsonb;
begin
  if h is null then raise exception 'Brak dostępu' using errcode = '42501'; end if;
  select * into r from trial_passes where code_hash = h for update;
  if r.id is null or r.closed_at is not null or r.expires_at <= now() then raise exception 'Tydzień próbny minął' using errcode = '42501'; end if;
  if char_length(txt) = 0 then raise exception 'Pusta wiadomość'; end if;
  if (select count(*) from jsonb_array_elements(r.messages) x where x ->> 'from' = 'guest' and (x ->> 'at')::timestamptz > now() - interval '1 hour') >= 20 then
    raise exception 'Za dużo wiadomości. Odczekaj chwilę.';
  end if;
  m := jsonb_build_object('id', replace(gen_random_uuid()::text, '-', ''), 'at', now(), 'from', 'guest', 'text', txt);
  update trial_passes
  set messages = (select coalesce(jsonb_agg(x order by o), '[]'::jsonb) from (
                    select x, o from jsonb_array_elements(r.messages || jsonb_build_array(m)) with ordinality t(x, o) order by o desc limit 100) s),
      joined_at = case when p_join then coalesce(joined_at, now()) else joined_at end
  where id = r.id
  returning * into r;
  begin
    perform push_send('trainer', null, case when p_join then 'Chce dołączyć: ' else 'Tydzień próbny: ' end || r.name, left(txt, 120), '/app/', 'trial-' || r.id, null);
  exception when others then null; -- bez powiadomień (np. sekcja 20 nie uruchomiona) wiadomość i tak zostaje
  end;
  return jsonb_build_object('messages', r.messages, 'joinedAt', r.joined_at);
end $$;

create or replace function public.trial_send(p_code text, p_text text) returns jsonb
language sql security definer set search_path = public as $$ select public.trial_post(p_code, p_text, false); $$;
create or replace function public.trial_join(p_code text, p_text text) returns jsonb
language sql security definer set search_path = public as $$ select public.trial_post(p_code, p_text, true); $$;

-- Odpowiedź trenera w rozmowie z gościem.
create or replace function public.trial_reply(p_id uuid, p_text text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare txt text := left(btrim(coalesce(p_text, '')), 1000); out jsonb;
begin
  if not is_trainer() then raise exception 'Brak dostępu' using errcode = '42501'; end if;
  if char_length(txt) = 0 then raise exception 'Pusta wiadomość'; end if;
  update trial_passes
  set messages = (select coalesce(jsonb_agg(x order by o), '[]'::jsonb) from (
                    select x, o from jsonb_array_elements(messages || jsonb_build_array(jsonb_build_object(
                      'id', replace(gen_random_uuid()::text, '-', ''), 'at', now(), 'from', 'trainer', 'text', txt))) with ordinality t(x, o)
                    order by o desc limit 100) s)
  where id = p_id
  returning messages into out;
  if out is null then raise exception 'Brak takiego dostępu próbnego'; end if;
  return out;
end $$;

-- Uprawnienia do funkcji
revoke all on function public.staff_norm_perms(text, jsonb), public.staff_me(), public.is_staff(), public.has_staff_perm(text, text, text), public.has_staff_client(text),
  public.account_role(), public.staff_fields(text), public.jsonb_pick(jsonb, text[]), public.staff_client_view(jsonb, text), public.staff_snapshot(),
  public.staff_save_payments(text, jsonb), public.staff_can_read_object(text, text), public.staff_request_access(uuid, text),
  public.client_staff_requests(), public.client_staff_decide(uuid, boolean), public.trial_code_hash(text), public.trial_clean_workout(jsonb),
  public.trial_create(text, text, uuid, jsonb, int), public.trial_open(text), public.trial_post(text, text, boolean),
  public.trial_send(text, text), public.trial_join(text, text), public.trial_reply(uuid, text) from public, anon;
grant execute on function public.staff_me(), public.is_staff(), public.has_staff_perm(text, text, text), public.has_staff_client(text), public.account_role(),
  public.staff_snapshot(), public.staff_save_payments(text, jsonb), public.staff_can_read_object(text, text), public.staff_request_access(uuid, text),
  public.client_staff_requests(), public.client_staff_decide(uuid, boolean), public.trial_create(text, text, uuid, jsonb, int),
  public.trial_reply(uuid, text), public.staff_norm_perms(text, jsonb), public.staff_fields(text), public.jsonb_pick(jsonb, text[]),
  public.staff_client_view(jsonb, text) to authenticated;
-- gość bez konta: tylko te trzy funkcje (każda sprawdza kod i termin)
grant execute on function public.trial_open(text), public.trial_send(text, text), public.trial_join(text, text) to anon, authenticated;
revoke all on function public.trial_post(text, text, boolean) from authenticated;

-- połączone aplikacje (sekcja 33) tylko czytają — także nowe tabele
do $$
declare t text;
begin
  foreach t in array array['staff', 'staff_client_access', 'staff_notes', 'staff_log', 'trial_passes'] loop
    execute format('drop trigger if exists zz_block_oauth_writes on public.%I', t);
    execute format('create trigger zz_block_oauth_writes before insert or update or delete on public.%I for each row execute function public.block_oauth_writes()', t);
  end loop;
end $$;
notify pgrst, 'reload schema';

-- ============================================================================================================
-- 53. Prywatne dane trenera: cele miesiąca (w tym cel przychodu) i czasy dojazdu. Były zapisywane w profilu
--     trenera (trainer_profile.data.monthGoals / .travel, sekcja 48), a profil czyta każdy zalogowany
--     podopieczny (sekcja 29, reguła read_all). Teraz leżą w osobnej tabeli trainer_private (tylko trener).
--     a) tabela trainer_private (id, data jsonb, updated_at) + RLS tylko is_trainer(),
--     b) przeniesienie istniejących wartości z trainer_profile.data i usunięcie ich stamtąd,
--     c) strażnik: gdy starsza wersja aplikacji wpisze monthGoals / travel do profilu, baza przenosi je
--        do trainer_private i usuwa z profilu (podopieczny nigdy ich nie zobaczy),
--     d) połączone aplikacje (sekcja 33) tylko czytają.
--     Aplikacja: src/data/trainerProfile.ts (odczyt i zapis), src/lib/trainerPrivate.ts.
--     Wymaga sekcji 6, 29 i 33 (is_trainer, trainer_profile, block_oauth_writes). Można uruchomić ponownie.
-- ============================================================================================================
create table if not exists public.trainer_private (
  id text primary key,
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  updated_at timestamptz not null default now()
);
alter table public.trainer_private enable row level security;
drop policy if exists trainer_all on public.trainer_private;
create policy trainer_all on public.trainer_private for all to authenticated
  using ((select public.is_trainer())) with check ((select public.is_trainer()));
revoke all on public.trainer_private from public, anon, authenticated;
grant select, insert, update on public.trainer_private to authenticated;

-- b) przeniesienie: wartości już zapisane w trainer_private mają pierwszeństwo (ponowne uruchomienie nic nie psuje)
do $$
begin
  if to_regclass('public.trainer_profile') is null then
    raise exception 'Brak tabeli trainer_profile. Najpierw uruchom sekcję 29.';
  end if;
  insert into public.trainer_private (id, data, updated_at)
  select p.id,
         jsonb_strip_nulls(jsonb_build_object(
           'monthGoals', case when jsonb_typeof(p.data -> 'monthGoals') = 'object' then p.data -> 'monthGoals' end,
           'travel', case when jsonb_typeof(p.data -> 'travel') = 'object' then p.data -> 'travel' end)),
         now()
  from public.trainer_profile p
  where p.data ? 'monthGoals' or p.data ? 'travel'
  on conflict (id) do update
    set data = excluded.data || public.trainer_private.data, updated_at = now();
  update public.trainer_profile set data = data - 'monthGoals' - 'travel', updated_at = now()
  where data ? 'monthGoals' or data ? 'travel';
end $$;

-- c) strażnik na profilu: prywatne pola nigdy nie zostają w trainer_profile.data
create or replace function public.guard_trainer_profile_private() returns trigger
language plpgsql set search_path = public as $$
declare priv jsonb;
begin
  if not (new.data ? 'monthGoals' or new.data ? 'travel') then return new; end if;
  priv := jsonb_strip_nulls(jsonb_build_object(
    'monthGoals', case when jsonb_typeof(new.data -> 'monthGoals') = 'object' then new.data -> 'monthGoals' end,
    'travel', case when jsonb_typeof(new.data -> 'travel') = 'object' then new.data -> 'travel' end));
  if priv <> '{}'::jsonb and (select public.is_trainer()) then
    insert into trainer_private (id, data, updated_at) values (new.id, priv, now())
    on conflict (id) do update set data = trainer_private.data || excluded.data, updated_at = now();
  end if;
  new.data := new.data - 'monthGoals' - 'travel';
  return new;
end $$;
revoke all on function public.guard_trainer_profile_private() from public, anon;
drop trigger if exists guard_trainer_profile_private on public.trainer_profile;
create trigger guard_trainer_profile_private before insert or update on public.trainer_profile
  for each row execute function public.guard_trainer_profile_private();

-- d) połączone aplikacje (sekcja 33) tylko czytają, także nową tabelę
drop trigger if exists zz_block_oauth_writes on public.trainer_private;
create trigger zz_block_oauth_writes before insert or update or delete on public.trainer_private
  for each row execute function public.block_oauth_writes();
notify pgrst, 'reload schema';

-- ============================================================================================================
-- 54. Poprawki po przeglądzie sekcji 49 (współpracownicy, tydzień próbny, logowanie dwuetapowe).
--     a) mfa_ok(): drugi krok wymagany tylko wtedy, gdy konto ma potwierdzony KOD Z APLIKACJI (albo klucz /
--        telefon). Sam zestaw kodów zapasowych (osobny czynnik w auth.mfa_factors) nie może wymuszać kodu:
--        po wyłączeniu kodu z aplikacji trener nie miałby czym się potwierdzić i panel by się nie otwierał.
--     b) Notatki współpracownika dla trenera: najwyżej 50 na dobę od jednej osoby (ochrona przed zalaniem).
--     (Prywatne cele i dojazdy trenera: sekcja 53, tabela trainer_private.)
--     Wymaga sekcji 49. Można uruchomić ponownie.
-- ============================================================================================================
create or replace function public.mfa_ok() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f
                     where f.user_id = auth.uid() and f.status::text = 'verified'
                       and f.factor_type::text in ('totp', 'webauthn', 'phone'));
$$;
revoke all on function public.mfa_ok() from public, anon;
grant execute on function public.mfa_ok() to authenticated;

-- b) limit notatek współpracownika
create or replace function public.staff_note_fill() returns trigger
language plpgsql security definer set search_path = public as $$
declare me staff := staff_me();
begin
  if me.id is null then raise exception 'Brak dostępu' using errcode = '42501'; end if;
  if (select count(*) from staff_notes n where n.staff_id = me.id and n.created_at > now() - interval '1 day') >= 50 then
    raise exception 'Za dużo notatek jednego dnia. Spróbuj jutro.' using errcode = '54000';
  end if;
  new.id := gen_random_uuid();
  new.staff_id := me.id;
  new.author := left(coalesce(nullif(btrim(me.name), ''), me.email) || coalesce(' · ' || me.specialty, ''), 200);
  new.text := left(btrim(new.text), 4000);
  new.created_at := now();
  return new;
end $$;
revoke all on function public.staff_note_fill() from public, anon, authenticated;
notify pgrst, 'reload schema';

-- ============================================================================================================
-- 55. Cykl menstruacyjny (sekcja 50): dwie poprawki bezpieczeństwa po testach. Można uruchomić ponownie.
--     a) Tabela client_cycle powstała po sekcjach 33 i 39, więc przy uruchamianiu sekcji po kolei nie dostała
--        blokady zapisu dla połączonych aplikacji (tokeny OAuth mają tylko czytać). Pętla jak w sekcji 33
--        zakłada blokadę na wszystkich tabelach, także dodanych później.
--     b) cycle_for_trainer: trener dostaje daty tylko wtedy, gdy podopieczna udostępniła cykl ORAZ ma aktualną
--        zgodę na dane o zdrowiu (ostatni wpis zgody „health” włączony albo zgoda z dawnej ankiety,
--        tak jak liczy aplikacja: lib/rodo.ts). Po wycofaniu zgody baza przestaje oddawać daty, a nie tylko
--        aplikacja przestaje je pokazywać. Objawy dalej nie wychodzą do trenera.
-- ============================================================================================================
do $$
declare t text;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r'
  loop
    execute format('drop trigger if exists zz_block_oauth_writes on public.%I', t);
    execute format('create trigger zz_block_oauth_writes before insert or update or delete on public.%I for each row execute function public.block_oauth_writes()', t);
  end loop;
end $$;

create or replace function public.cycle_for_trainer(p_client_id text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object(
           'starts', case when jsonb_typeof(c.data -> 'starts') = 'array' then c.data -> 'starts' else '[]'::jsonb end,
           'periodDays', c.data -> 'periodDays',
           'share', true))
  from client_cycle c
  join clients k on k.id = c.client_id
  where c.client_id = p_client_id and c.share and (select public.is_trainer())
    and coalesce(
          (select x ->> 'on' = 'true'
             from jsonb_array_elements(case when jsonb_typeof(k.data -> 'consents') = 'array' then k.data -> 'consents' else '[]'::jsonb end)
                  with ordinality as e(x, ord)
            where x ->> 'id' = 'health'
            order by ord desc limit 1),
          coalesce(k.data #>> '{intake,consentAt}', '') <> '');
$$;
revoke all on function public.cycle_for_trainer(text) from public, anon;
grant execute on function public.cycle_for_trainer(text) to authenticated;
notify pgrst, 'reload schema';

-- ============================================================================================================
-- 56. Miejsca u podopiecznego bez finansów trenera. Tabela locations trzyma w data także stawkę klubu (clubRate)
--     i historię wypłat (payouts), a reguła client_read pozwalała podopiecznemu czytać całe wiersze. Teraz
--     podopieczny dostaje miejsca tylko przez client_locations() (bez clubRate, payouts puste), a bezpośredni
--     odczyt tabeli ma wyłącznie trener (współpracownik: staff_snapshot, sekcja 49). Dodatkowo: zbędne uprawnienia
--     anon i TRUNCATE / REFERENCES / TRIGGER zdjęte z tabel (RLS i tak blokował odczyt). Można uruchomić ponownie.
-- ============================================================================================================
create or replace function public.client_locations() returns setof jsonb
language sql stable security definer set search_path = public as $$
  select (l.data - 'clubRate') || '{"payouts": []}'::jsonb
  from locations l
  where exists (select 1 from my_client_ids())
  order by l.id;
$$;
revoke all on function public.client_locations() from public, anon;
grant execute on function public.client_locations() to authenticated;
drop policy if exists client_read on public.locations;

do $$
declare t text;
begin
  for t in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' loop
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke truncate, references, trigger on public.%I from authenticated', t);
  end loop;
end $$;
notify pgrst, 'reload schema';

-- ============================================================================================================
-- 61. Sen i proste cele żywieniowe podopiecznego (aplikacja: suwak snu na ekranie „Dziś”, liczniki „porcja
--     białka / szklanka wody” bez liczenia kalorii). Jeden wpis na dzień w clients.data.dayExtra:
--     { date, sleepMin (0–960 minut), food: { <id celu>: 0–20 } }. Zapisuje podopieczny (tylko u siebie) albo
--     trener; anon nic. Zapis profilu przez trenera tej listy nie nadpisuje (strażnik guard_client_entries61).
--     Osobna funkcja, żeby nie ruszać save_client_entry. Można uruchomić ponownie.
-- ============================================================================================================
create or replace function public.save_day_extra(p_client_id text, p_kind text, p_entry jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  d text;
  e jsonb;
  old_e jsonb;
  food jsonb := '{}'::jsonb;
  k text;
  v jsonb;
  n int := 0;
begin
  perform set_config('fitowa.rpc', '1', true); -- zapis przez funkcję podopiecznego (jak save_client_entry)
  if not (is_trainer() or p_client_id in (select my_client_ids())) then raise exception 'Brak dostępu'; end if;
  if p_kind is distinct from 'dayExtra' then raise exception 'Nieznany rodzaj wpisu: %', p_kind; end if;
  if jsonb_typeof(p_entry) is distinct from 'object' then raise exception 'Nieprawidłowy wpis'; end if;
  d := p_entry ->> 'date';
  if coalesce(d, '') !~ '^\d{4}-\d{2}-\d{2}$' or d::date > current_date + 1 or d::date < current_date - 60 then raise exception 'Zła data'; end if;
  select x into old_e from clients c,
    jsonb_array_elements(case when jsonb_typeof(c.data -> 'dayExtra') = 'array' then c.data -> 'dayExtra' else '[]'::jsonb end) x
  where c.id = p_client_id and x ->> 'date' = d limit 1;
  e := jsonb_build_object('date', d);
  -- sen: nowa wartość albo dotychczasowa (wpis celu żywieniowego nie kasuje snu)
  if p_entry ? 'sleepMin' and jsonb_typeof(p_entry -> 'sleepMin') <> 'null' then
    if jsonb_typeof(p_entry -> 'sleepMin') <> 'number' or (p_entry ->> 'sleepMin')::numeric < 0 or (p_entry ->> 'sleepMin')::numeric > 960 then
      raise exception 'Zła wartość: sleepMin'; end if;
    e := e || jsonb_build_object('sleepMin', round((p_entry ->> 'sleepMin')::numeric));
  elsif old_e ? 'sleepMin' then
    e := e || jsonb_build_object('sleepMin', old_e -> 'sleepMin');
  end if;
  -- cele żywieniowe: najwyżej 12 liczników, klucz = krótki identyfikator, wartość 0–20
  if jsonb_typeof(p_entry -> 'food') = 'object' then
    for k, v in select * from jsonb_each(p_entry -> 'food') loop
      n := n + 1;
      if n > 12 or k !~ '^[A-Za-z0-9_-]{1,40}$' or jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric < 0 or (v #>> '{}')::numeric > 20 then
        raise exception 'Zły cel żywieniowy'; end if;
      food := food || jsonb_build_object(k, round((v #>> '{}')::numeric));
    end loop;
    e := e || jsonb_build_object('food', food);
  elsif jsonb_typeof(old_e -> 'food') = 'object' then
    e := e || jsonb_build_object('food', old_e -> 'food');
  end if;

  update clients
  set data = jsonb_set(data, array['dayExtra'],
        coalesce((select jsonb_agg(x order by ord) from (
          select x, ord from jsonb_array_elements(case when jsonb_typeof(data -> 'dayExtra') = 'array' then data -> 'dayExtra' else '[]'::jsonb end)
            with ordinality t(x, ord)
          where x ->> 'date' is distinct from d
          order by ord desc limit 399) s), '[]'::jsonb)
        || jsonb_build_array(e)),
      updated_at = now()
  where id = p_client_id;
end $$;
revoke all on function public.save_day_extra(text, text, jsonb) from public, anon;
grant execute on function public.save_day_extra(text, text, jsonb) to authenticated;

-- Strażnik: listę dayExtra zmienia tylko save_day_extra (zapis całego profilu przez trenera jej nie cofa).
create or replace function public.guard_client_entries61() returns trigger
language plpgsql set search_path = public as $$
begin
  if coalesce(current_setting('fitowa.rpc', true), '') = '1' then return new; end if;
  new.data := (new.data - 'dayExtra')
    || case when old.data ? 'dayExtra' then jsonb_build_object('dayExtra', old.data -> 'dayExtra') else '{}'::jsonb end;
  return new;
end $$;
drop trigger if exists guard_client_entries61 on public.clients;
create trigger guard_client_entries61 before update on public.clients
  for each row execute function public.guard_client_entries61();
notify pgrst, 'reload schema';

-- ============================================================================================================
-- 62. Grupy: stałe grupy i zajęcia grupowe (Podopieczni → „Grupy”; opis modelu: budowa/GRUPY-model.md,
--     logika w aplikacji: src/lib/groups.ts, groupPlan.ts, classBlocks.ts). Można uruchomić ponownie.
--     a) groups: jedna grupa w wierszu (data = nazwa, skład, stałe terminy, miejsce, poziom, limit miejsc, plan
--        z ciężarami osób i wyjątkami, układ zajęć, ogłoszenia). Kolumna seen = kto otworzył ogłoszenie i co
--        odpisał: {idOgłoszenia: {idPodopiecznego: {at, reply, replyAt}}}, pisana tylko przez funkcję
--        podopiecznego, więc zapis trenera (data) jej nie nadpisuje.
--     b) group_classes: jeden termin zajęć w wierszu (data = termin, limit, zapisy trenera, lista obecności,
--        układ). Kolumna rpc = zapisy i wypisania z aplikacji podopiecznych (lista jak data.signups); na osobę
--        wygrywa nowszy wpis („at”). Zapis trenera jej nie nadpisuje.
--     c) Dostęp: trener wszystko (reguła trainer_all). Podopieczny NIE czyta tabel: dostaje wersję okrojoną
--        z client_groups() i client_group_classes(): tylko grupy, do których należy (imiona bez nazwisk, własny
--        ciężar, własne wyjątki, ogłoszenia do niego) oraz grafik grup z otwartymi zapisami (bez imion);
--        na zajęciach liczby miejsc, własny zapis i własna obecność. Bez kontaktu, zdrowia, płatności.
--     d) client_class_signup: podopieczny zapisuje i wypisuje tylko siebie, tylko przed początkiem zajęć;
--        baza pilnuje limitu miejsc, listy rezerwowej i wejścia pierwszej osoby z rezerwy na zwolnione miejsce.
--        Termin stałej grupy bez wiersza powstaje przy pierwszym zapisie, tylko gdy grupa ma taki stały termin.
--     e) client_group_ann_seen: podopieczny oznacza ogłoszenie do siebie jako otwarte (i skrót odpowiedzi;
--        pełna odpowiedź idzie zwykłą drogą do prywatnej rozmowy z trenerem: add_client_note).
--     Konto bez logowania (anon) nie ma dostępu do niczego. Współpracownicy (sekcja 49) nie widzą grup.
-- ============================================================================================================
create table if not exists public.groups (
  id text primary key,
  data jsonb not null check (jsonb_typeof(data) = 'object' and data ->> 'id' = id and jsonb_typeof(data -> 'name') = 'string' and pg_column_size(data) < 1048576),
  seen jsonb not null default '{}'::jsonb check (jsonb_typeof(seen) = 'object'),
  updated_at timestamptz not null default now()
);
create table if not exists public.group_classes (
  id text primary key,
  group_id text references public.groups(id) on delete cascade,
  date date not null,
  data jsonb not null check (jsonb_typeof(data) = 'object' and data ->> 'id' = id and jsonb_typeof(data -> 'time') = 'string' and pg_column_size(data) < 262144),
  rpc jsonb not null default '[]'::jsonb check (jsonb_typeof(rpc) = 'array'),
  updated_at timestamptz not null default now()
);
create index if not exists group_classes_group_date on public.group_classes (group_id, date);
create index if not exists group_classes_date on public.group_classes (date);

alter table public.groups enable row level security;
alter table public.group_classes enable row level security;
drop policy if exists trainer_all on public.groups;
create policy trainer_all on public.groups for all to authenticated using ((select public.is_trainer())) with check ((select public.is_trainer()));
drop policy if exists trainer_all on public.group_classes;
create policy trainer_all on public.group_classes for all to authenticated using ((select public.is_trainer())) with check ((select public.is_trainer()));
revoke all on public.groups, public.group_classes from anon, authenticated;
grant select, insert, update, delete on public.groups, public.group_classes to authenticated;

-- połączone aplikacje (tokeny OAuth, sekcja 33) tylko czytają: blokada zapisu także na nowych tabelach
do $$
declare t text;
begin
  if to_regprocedure('public.block_oauth_writes()') is null then return; end if;
  foreach t in array array['groups', 'group_classes'] loop
    execute format('drop trigger if exists zz_block_oauth_writes on public.%I', t);
    execute format('create trigger zz_block_oauth_writes before insert or update or delete on public.%I for each row execute function public.block_oauth_writes()', t);
  end loop;
end $$;

-- Zapisy na zajęcia z obu źródeł (data.signups trenera + kolumna rpc): na osobę nowszy wpis.
create or replace function public.group_class_signups(p_data jsonb, p_rpc jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select coalesce(jsonb_agg(t.s order by t.s ->> 'at', t.s ->> 'clientId'), '[]'::jsonb)
  from (
    select distinct on (x ->> 'clientId') x as s
    from jsonb_array_elements(
           (case when jsonb_typeof(p_data -> 'signups') = 'array' then p_data -> 'signups' else '[]'::jsonb end)
           || (case when jsonb_typeof(p_rpc) = 'array' then p_rpc else '[]'::jsonb end)) x
    where jsonb_typeof(x) = 'object' and x ->> 'clientId' is not null and x ->> 'status' in ('in', 'wait', 'out')
    order by x ->> 'clientId', x ->> 'at' desc nulls last
  ) t;
$$;

-- Lista zajęć: {"in": [...], "wait": [...]}. Członkowie grupy (p_group; null = zajęcia bez stałej grupy) mają
-- miejsce z góry, chyba że się wypisali; osoby spoza grupy według zapisu. Tak samo liczy aplikacja (roster).
create or replace function public.group_class_roster(p_group jsonb, p_date text, p_signups jsonb) returns jsonb
language sql immutable set search_path = public as $$
  with members as (
    select m.id, m.ord
    from jsonb_array_elements_text(case when jsonb_typeof(p_group -> 'memberIds') = 'array' then p_group -> 'memberIds' else '[]'::jsonb end) with ordinality m(id, ord)
    where coalesce(p_group -> 'joined' ->> m.id, '') <= p_date
  ), s as (
    select x ->> 'clientId' as id, x ->> 'status' as status, coalesce(x ->> 'at', '') as at
    from jsonb_array_elements(case when jsonb_typeof(p_signups) = 'array' then p_signups else '[]'::jsonb end) x
  )
  select jsonb_build_object(
    'in', coalesce((select jsonb_agg(q.id order by q.k, q.ord, q.at, q.id) from (
              select m.id, 0 as k, m.ord, '' as at from members m where not exists (select 1 from s where s.id = m.id and s.status = 'out')
              union all
              select s.id, 1, 0, s.at from s where s.status = 'in' and not exists (select 1 from members m where m.id = s.id)) q), '[]'::jsonb),
    'wait', coalesce((select jsonb_agg(s.id order by s.at, s.id) from s where s.status = 'wait' and not exists (select 1 from members m where m.id = s.id)), '[]'::jsonb));
$$;

-- Plan grupy dla jednej osoby: tylko jej ciężary i jej wyjątki.
create or replace function public.group_plan_for(p_plan jsonb, p_me text) returns jsonb
language sql immutable set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'name', p_plan -> 'name', 'weeks', p_plan -> 'weeks', 'startDate', p_plan -> 'startDate',
    'workouts', coalesce((
      select jsonb_agg(jsonb_build_object('id', w -> 'id', 'name', w -> 'name', 'exercises', coalesce((
               select jsonb_agg((e - 'loads') || case when coalesce(e -> 'loads' ->> p_me, '') <> '' then jsonb_build_object('loads', jsonb_build_object(p_me, e -> 'loads' -> p_me)) else '{}'::jsonb end order by eo)
               from jsonb_array_elements(case when jsonb_typeof(w -> 'exercises') = 'array' then w -> 'exercises' else '[]'::jsonb end) with ordinality x(e, eo)
               where jsonb_typeof(e) = 'object'), '[]'::jsonb)) order by wo)
      from jsonb_array_elements(case when jsonb_typeof(p_plan -> 'workouts') = 'array' then p_plan -> 'workouts' else '[]'::jsonb end) with ordinality y(w, wo)
      where jsonb_typeof(w) = 'object'), '[]'::jsonb),
    'exceptions', coalesce((
      select jsonb_agg(x order by o)
      from jsonb_array_elements(case when jsonb_typeof(p_plan -> 'exceptions') = 'array' then p_plan -> 'exceptions' else '[]'::jsonb end) with ordinality z(x, o)
      where x ->> 'clientId' = p_me), '[]'::jsonb)));
$$;

-- Grupa dla podopiecznego. p_me = jego id, gdy należy do grupy; null = spoza grupy (sam grafik i liczba osób).
create or replace function public.group_member_view(p_data jsonb, p_seen jsonb, p_me text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', p_data -> 'id', 'name', p_data -> 'name',
    'memberIds', case when p_me is null then '[]'::jsonb else jsonb_build_array(p_me) end,
    'slots', case when jsonb_typeof(p_data -> 'slots') = 'array' then p_data -> 'slots' else '[]'::jsonb end,
    'locationId', p_data -> 'locationId', 'level', p_data -> 'level', 'capacity', p_data -> 'capacity',
    'open', case when p_data ->> 'open' = 'true' then true end, 'since', p_data -> 'since',
    'view', jsonb_build_object(
      'member', p_me is not null,
      'names', case when p_me is null then '[]'::jsonb else coalesce((
                 select jsonb_agg((regexp_split_to_array(btrim(c.data ->> 'name'), '\s+'))[1] order by m.ord)
                 from jsonb_array_elements_text(case when jsonb_typeof(p_data -> 'memberIds') = 'array' then p_data -> 'memberIds' else '[]'::jsonb end) with ordinality m(id, ord)
                 join clients c on c.id = m.id), '[]'::jsonb) end,
      'count', case when jsonb_typeof(p_data -> 'memberIds') = 'array' then jsonb_array_length(p_data -> 'memberIds') else 0 end),
    'joined', case when p_me is not null and p_data -> 'joined' ? p_me then jsonb_build_object(p_me, p_data -> 'joined' -> p_me) end,
    'plan', case when p_me is not null and jsonb_typeof(p_data -> 'plan') = 'object' then public.group_plan_for(p_data -> 'plan', p_me) end,
    'blocks', case when p_me is not null and jsonb_typeof(p_data -> 'blocks') = 'array' then (select coalesce(jsonb_agg(b - 'needs' order by o), '[]'::jsonb) from jsonb_array_elements(p_data -> 'blocks') with ordinality t(b, o) where jsonb_typeof(b) = 'object') end,
    'announcements', case when p_me is not null then coalesce((
        select jsonb_agg(jsonb_build_object('id', a -> 'id', 'at', a -> 'at', 'text', a -> 'text', 'to', jsonb_build_array(p_me),
                 'seen', case when coalesce(p_seen -> (a ->> 'id') -> p_me, a -> 'seen' -> p_me) is not null
                              then jsonb_build_object(p_me, coalesce(p_seen -> (a ->> 'id') -> p_me, a -> 'seen' -> p_me)) end) order by o)
        from jsonb_array_elements(case when jsonb_typeof(p_data -> 'announcements') = 'array' then p_data -> 'announcements' else '[]'::jsonb end) with ordinality t(a, o)
        where jsonb_typeof(a -> 'to') = 'array' and a -> 'to' ? p_me), '[]'::jsonb) end));
$$;

-- Zajęcia dla podopiecznego: liczby miejsc, tylko własny zapis i własna obecność; imiona zapisanych, gdy sam ma miejsce.
create or replace function public.group_class_member_view(p_class jsonb, p_rpc jsonb, p_group jsonb, p_me text) returns jsonb
language sql stable security definer set search_path = public as $$
  with s as (select public.group_class_signups(p_class, p_rpc) as arr),
       r as (select public.group_class_roster(case when p_class ->> 'groupId' is not null and p_class ->> 'groupId' = p_group ->> 'id' then p_group end, p_class ->> 'date', s.arr) as ro from s)
  select jsonb_strip_nulls(jsonb_build_object(
    'id', p_class -> 'id', 'groupId', p_class -> 'groupId', 'name', p_class -> 'name', 'date', p_class -> 'date', 'time', p_class -> 'time',
    'duration', p_class -> 'duration', 'locationId', p_class -> 'locationId', 'level', p_class -> 'level', 'capacity', p_class -> 'capacity',
    'open', case when p_class ->> 'open' = 'true' then true end, 'cancelled', case when p_class ->> 'cancelled' = 'true' then true end,
    'note', p_class -> 'note', 'workoutId', p_class -> 'workoutId',
    'blocks', case when jsonb_typeof(p_class -> 'blocks') = 'array' then (select coalesce(jsonb_agg(b - 'needs' order by o), '[]'::jsonb) from jsonb_array_elements(p_class -> 'blocks') with ordinality t(b, o) where jsonb_typeof(b) = 'object') end,
    'signups', coalesce((select jsonb_agg(x) from s, jsonb_array_elements(s.arr) x where x ->> 'clientId' = p_me), '[]'::jsonb),
    'attendance', case when jsonb_typeof(p_class -> 'attendance') = 'object' and p_class -> 'attendance' ? p_me then jsonb_build_object(p_me, p_class -> 'attendance' -> p_me) end,
    'attendanceAt', case when jsonb_typeof(p_class -> 'attendance') = 'object' and p_class -> 'attendance' ? p_me then p_class -> 'attendanceAt' end,
    'view', jsonb_build_object(
      'taken', jsonb_array_length(r.ro -> 'in'), 'waiting', jsonb_array_length(r.ro -> 'wait'),
      'names', case when r.ro -> 'in' ? p_me then coalesce((
                 select jsonb_agg((regexp_split_to_array(btrim(c.data ->> 'name'), '\s+'))[1] order by m.ord)
                 from jsonb_array_elements_text(r.ro -> 'in') with ordinality m(id, ord) join clients c on c.id = m.id), '[]'::jsonb) end)))
  from r;
$$;

-- Podopieczny: jego grupy (pełna karta w wersji okrojonej) i grupy z otwartymi zapisami (sam grafik).
create or replace function public.client_groups() returns setof jsonb
language sql stable security definer set search_path = public as $$
  select public.group_member_view(g.data, g.seen, m.id)
  from groups g
  left join lateral (select i.id from my_client_ids() i(id) where jsonb_typeof(g.data -> 'memberIds') = 'array' and g.data -> 'memberIds' ? i.id order by i.id limit 1) m on true
  where auth.uid() is not null and exists (select 1 from my_client_ids())
    and coalesce(g.data ->> 'archived', 'false') <> 'true'
    and (m.id is not null or coalesce(g.data ->> 'open', '') = 'true')
  order by g.id;
$$;

-- Podopieczny: zajęcia z ostatnich 10 tygodni i przyszłe, które wolno mu widzieć (jego grupy, otwarte zapisy, własny zapis).
create or replace function public.client_group_classes() returns setof jsonb
language sql stable security definer set search_path = public as $$
  select public.group_class_member_view(c.data, c.rpc, g.data, me.id)
  from group_classes c
  left join groups g on g.id = c.group_id
  cross join lateral (
    select i.id,
           (g.id is not null and jsonb_typeof(g.data -> 'memberIds') = 'array' and g.data -> 'memberIds' ? i.id) as member,
           exists (select 1 from jsonb_array_elements(public.group_class_signups(c.data, c.rpc)) x where x ->> 'clientId' = i.id) as signed
    from my_client_ids() i(id)
    order by 2 desc, 3 desc, 1
    limit 1) me
  where auth.uid() is not null
    and c.date >= current_date - 70
    and coalesce(me.signed
         or (c.group_id is not null and (me.member or (coalesce(g.data ->> 'open', '') = 'true' and coalesce(g.data ->> 'archived', 'false') <> 'true')))
         or (c.group_id is null and coalesce(c.data ->> 'open', '') = 'true'), false)
  order by c.date, c.id;
$$;

-- Podopieczny zapisuje (p_on) albo wypisuje SIEBIE. Zwraca zajęcia po zmianie w wersji dla podopiecznego.
create or replace function public.client_class_signup(p_client_id text, p_class_id text, p_group_id text, p_date text, p_time text, p_on boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c group_classes%rowtype;
  g jsonb;       -- grupa zajęć (null = zajęcia bez stałej grupy)
  gg jsonb;      -- grupa do liczenia listy (tylko gdy zajęcia są tej grupy)
  v_id text;
  sig jsonb;
  ro jsonb;
  cur text;
  member boolean;
  cap int;
  wid text;
  changed boolean := false;
  ts text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  -- tożsamość: tylko zalogowany podopieczny i tylko swoje id (trener zapisuje wiersz zwykłą drogą)
  if auth.uid() is null or p_client_id is null or p_on is null or not (p_client_id in (select my_client_ids())) then raise exception 'Brak dostępu'; end if;
  if exists (select 1 from clients where id = p_client_id and data ->> 'status' = 'zakończony') then raise exception 'Współpraca zakończona'; end if;
  if coalesce(p_class_id, '') = '' and (p_group_id is null or coalesce(p_date, '') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(p_time, '') !~ '^\d{2}:\d{2}$') then
    raise exception 'Nie ma takich zajęć';
  end if;
  v_id := coalesce(nullif(p_class_id, ''), 'gc-' || p_group_id || '-' || p_date || '-' || replace(p_time, ':', ''));
  if length(v_id) > 200 then raise exception 'Nie ma takich zajęć'; end if;
  -- jedna zmiana naraz na jednych zajęciach (limit miejsc), także gdy wiersza jeszcze nie ma
  perform pg_advisory_xact_lock(hashtext('group_class:' || v_id));
  select * into c from group_classes where id = v_id for update;
  if not found then
    -- termin stałej grupy bez wiersza: wolno go założyć tylko, gdy grupa naprawdę ma taki stały termin
    if p_group_id is null or coalesce(p_date, '') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(p_time, '') !~ '^\d{2}:\d{2}$'
       or v_id <> 'gc-' || p_group_id || '-' || p_date || '-' || replace(p_time, ':', '') then
      raise exception 'Nie ma takich zajęć';
    end if;
    select data into g from groups where id = p_group_id;
    if g is null or coalesce(g ->> 'archived', 'false') = 'true' or coalesce(g ->> 'since', '') > p_date
       or not exists (
         select 1 from jsonb_array_elements(case when jsonb_typeof(g -> 'slots') = 'array' then g -> 'slots' else '[]'::jsonb end) s
         where jsonb_typeof(s -> 'day') = 'number' and (s ->> 'day')::numeric = extract(isodow from p_date::date) and s ->> 'time' = p_time) then
      raise exception 'Nie ma takich zajęć';
    end if;
    c.id := v_id;
    c.group_id := p_group_id;
    c.date := p_date::date;
    c.rpc := '[]'::jsonb;
    c.data := jsonb_strip_nulls(jsonb_build_object(
      'id', v_id, 'groupId', p_group_id, 'name', g -> 'name', 'date', p_date, 'time', p_time,
      'duration', (select s -> 'duration' from jsonb_array_elements(g -> 'slots') s where (s ->> 'day')::numeric = extract(isodow from p_date::date) and s ->> 'time' = p_time limit 1),
      'locationId', g -> 'locationId', 'level', g -> 'level', 'signups', '[]'::jsonb));
  elsif c.group_id is not null then
    select data into g from groups where id = c.group_id;
  end if;
  if g is not null and c.data ->> 'groupId' = g ->> 'id' then gg := g; end if;
  member := coalesce(gg is not null and jsonb_typeof(gg -> 'memberIds') = 'array' and gg -> 'memberIds' ? p_client_id
            and coalesce(gg -> 'joined' ->> p_client_id, '') <= c.data ->> 'date', false);
  sig := group_class_signups(c.data, c.rpc);
  cur := (select x ->> 'status' from jsonb_array_elements(sig) x where x ->> 'clientId' = p_client_id limit 1);
  -- wolno: członek grupy, osoba już zapisana, grupa z otwartymi zapisami albo otwarte zajęcia bez grupy
  -- (coalesce: brak pola „open” daje NULL, a „not NULL” nie zatrzymałoby zapisu)
  if not coalesce(member or cur is not null
          or (g is not null and coalesce(g ->> 'open', '') = 'true' and coalesce(g ->> 'archived', 'false') <> 'true')
          or (c.group_id is null and coalesce(c.data ->> 'open', '') = 'true'), false) then
    raise exception 'Brak dostępu';
  end if;
  if c.data ->> 'cancelled' = 'true' then raise exception 'Te zajęcia są odwołane'; end if;
  if coalesce(c.data ->> 'date', '') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(c.data ->> 'time', '') !~ '^\d{1,2}:\d{2}$' then raise exception 'Nie ma takich zajęć'; end if;
  if ((c.data ->> 'date') || ' ' || (c.data ->> 'time'))::timestamp at time zone 'Europe/Warsaw' <= now() then raise exception 'Te zajęcia już się zaczęły'; end if;
  cap := coalesce(
    case when jsonb_typeof(c.data -> 'capacity') = 'number' then (c.data ->> 'capacity')::numeric::int end,
    case when jsonb_typeof(g -> 'capacity') = 'number' then (g ->> 'capacity')::numeric::int end, 8);
  if member then cur := case when cur = 'out' then 'out' else 'in' end; else cur := coalesce(cur, 'none'); end if;

  if p_on and cur not in ('in', 'wait') then
    ro := group_class_roster(gg, c.data ->> 'date', coalesce((select jsonb_agg(x) from jsonb_array_elements(sig) x where x ->> 'clientId' <> p_client_id), '[]'::jsonb));
    c.rpc := coalesce((select jsonb_agg(x) from jsonb_array_elements(c.rpc) x where x ->> 'clientId' <> p_client_id), '[]'::jsonb)
             || jsonb_build_array(jsonb_build_object('clientId', p_client_id, 'status', case when member or jsonb_array_length(ro -> 'in') < cap then 'in' else 'wait' end, 'at', ts, 'by', 'client'));
    changed := true;
  elsif not p_on and cur in ('in', 'wait') then
    c.rpc := coalesce((select jsonb_agg(x) from jsonb_array_elements(c.rpc) x where x ->> 'clientId' <> p_client_id), '[]'::jsonb)
             || jsonb_build_array(jsonb_build_object('clientId', p_client_id, 'status', 'out', 'at', ts, 'by', 'client'));
    changed := true;
    -- zwolnione miejsce: pierwsza osoba z listy rezerwowej wchodzi na listę
    for i in 1..50 loop
      ro := group_class_roster(gg, c.data ->> 'date', group_class_signups(c.data, c.rpc));
      exit when jsonb_array_length(ro -> 'in') >= cap or jsonb_array_length(ro -> 'wait') = 0;
      wid := ro -> 'wait' ->> 0;
      c.rpc := coalesce((select jsonb_agg(x) from jsonb_array_elements(c.rpc) x where x ->> 'clientId' <> wid), '[]'::jsonb)
               || jsonb_build_array(jsonb_build_object('clientId', wid, 'status', 'in', 'at', ts, 'by', 'client'));
    end loop;
  end if;
  if changed then
    insert into group_classes (id, group_id, date, data, rpc, updated_at) values (c.id, c.group_id, c.date, c.data, c.rpc, now())
    on conflict (id) do update set rpc = excluded.rpc, updated_at = now();
  end if;
  return group_class_member_view(c.data, c.rpc, g, p_client_id);
end $$;

-- Podopieczny otworzył ogłoszenie grupy wysłane do niego (p_reply = skrót odpowiedzi, najwyżej 300 znaków).
create or replace function public.client_group_ann_seen(p_client_id text, p_group_id text, p_ann_id text, p_reply text) returns void
language plpgsql security definer set search_path = public as $$
declare
  cur jsonb;
  r text := nullif(left(btrim(coalesce(p_reply, '')), 300), '');
  ts text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  if auth.uid() is null or p_client_id is null or not (p_client_id in (select my_client_ids())) then raise exception 'Brak dostępu'; end if;
  if p_ann_id is null or length(p_ann_id) > 80 then raise exception 'Nie ma takiego ogłoszenia'; end if;
  select coalesce(g.seen -> p_ann_id -> p_client_id, a -> 'seen' -> p_client_id, '{}'::jsonb) into cur
  from groups g, jsonb_array_elements(case when jsonb_typeof(g.data -> 'announcements') = 'array' then g.data -> 'announcements' else '[]'::jsonb end) a
  where g.id = p_group_id and a ->> 'id' = p_ann_id and jsonb_typeof(a -> 'to') = 'array' and a -> 'to' ? p_client_id
  limit 1;
  if cur is null then raise exception 'Nie ma takiego ogłoszenia'; end if;
  update groups
  set seen = jsonb_set(
        jsonb_set(seen, array[p_ann_id], coalesce(seen -> p_ann_id, '{}'::jsonb), true),
        array[p_ann_id, p_client_id],
        jsonb_strip_nulls(jsonb_build_object(
          'at', coalesce(cur ->> 'at', ts),
          'reply', coalesce(r, cur ->> 'reply'),
          'replyAt', case when r is not null then ts else cur ->> 'replyAt' end)),
        true)
  where id = p_group_id;
end $$;

revoke all on function public.group_class_signups(jsonb, jsonb), public.group_class_roster(jsonb, text, jsonb), public.group_plan_for(jsonb, text),
  public.group_member_view(jsonb, jsonb, text), public.group_class_member_view(jsonb, jsonb, jsonb, text) from public, anon, authenticated;
revoke all on function public.client_groups(), public.client_group_classes(), public.client_class_signup(text, text, text, text, text, boolean),
  public.client_group_ann_seen(text, text, text, text) from public, anon;
grant execute on function public.client_groups(), public.client_group_classes(), public.client_class_signup(text, text, text, text, text, boolean),
  public.client_group_ann_seen(text, text, text, text) to authenticated;
notify pgrst, 'reload schema';

-- ============================================================================================================
-- 63. Zajęcia grupowe na żywo między urządzeniami (Podopieczni → Grupy → „Zacznij zajęcia”; logika w aplikacji:
--     src/lib/groupLive.ts, src/lib/classTimer.ts, src/data/classLive.ts). Można uruchomić ponownie.
--     Wymaga sekcji 6 (is_trainer, my_client_ids) i 62 (grupy).
--     a) class_live: jeden wiersz na trwające zajęcia. Telefon trenera wysyła do niego okrojony stan:
--        pub     = to, co wolno pokazać na sali: nazwa zajęć, stoper, stacje i SAME IMIONA (bez nazwisk,
--                  ciężarów, zdrowia i powodów zamienników),
--        members = wycinek dla każdego uczestnika z kontem {idPodopiecznego: {jego stacja, jego dawki z własnym
--                  ciężarem, serie, które może teraz odhaczyć}}; funkcja oddaje uczestnikowi tylko jego klucz,
--        ticks   = to, co zapisują uczestnicy {idPodopiecznego: {seen, done: {klucz: kiedy}, help, hard}};
--                  pisane tylko przez funkcje uczestnika, więc wysyłka trenera (pub, members) ich nie nadpisuje,
--        self    = czy trener włączył na tych zajęciach „uczestnicy odhaczają sami” (domyślnie wyłączone),
--        code    = 6 cyfr dla ekranu sali, losowany przez bazę, ważny do końca zajęć (expires_at / ended_at),
--        token   = długi losowy klucz, który ekran sali dostaje raz po wpisaniu poprawnego kodu.
--     b) Dostęp do tabeli: tylko trener (reguła trainer_all). Podopieczny i konto bez logowania (anon) NIE czytają
--        tabeli. class_live_tries (licznik błędnych kodów) nie ma żadnej reguły: dostęp tylko z funkcji.
--     c) Funkcje (SECURITY DEFINER, search_path = public, tożsamość sprawdzana w środku):
--        class_live_open(zajęcia, grupa, minuty)      trener: otwiera połączenie, baza losuje kod i klucz
--        class_live_push(zajęcia, pub, members, self, koniec)  trener: wysyła stan, w odpowiedzi dostaje ticks
--        class_live_me(podopieczny)                   uczestnik: trwające zajęcia, w których jest na liście:
--                                                     pub + wyłącznie własny wycinek i własne ticks
--        class_live_tick(podopieczny, zajęcia, klucz, on, pomoc, za ciężko)  uczestnik: odhacza WŁASNĄ serię,
--                                                     tylko gdy self = true i tylko klucz, który trener właśnie
--                                                     otworzył w jego wycinku (members[id].open)
--        class_live_join(kod)                         ekran sali (anon): poprawny kod → klucz; błędne próby są
--                                                     liczone (40 na 10 minut łącznie, potem odmowa)
--        class_live_screen(klucz)                     ekran sali (anon): samo pub, do końca ważności
-- ============================================================================================================
create table if not exists public.class_live (
  class_id text primary key check (length(class_id) between 1 and 200),
  group_id text,
  pub jsonb not null default '{}'::jsonb check (jsonb_typeof(pub) = 'object' and pg_column_size(pub) < 65536),
  members jsonb not null default '{}'::jsonb check (jsonb_typeof(members) = 'object' and pg_column_size(members) < 262144),
  ticks jsonb not null default '{}'::jsonb check (jsonb_typeof(ticks) = 'object' and pg_column_size(ticks) < 262144),
  self boolean not null default false,
  code text not null check (code ~ '^\d{6}$'),
  token text not null check (length(token) >= 32),
  expires_at timestamptz not null,
  ended_at timestamptz,
  updated_at timestamptz not null default now()
);
create index if not exists class_live_code on public.class_live (code);
create unique index if not exists class_live_token on public.class_live (token);
create table if not exists public.class_live_tries (at timestamptz not null default now());
create index if not exists class_live_tries_at on public.class_live_tries (at);

alter table public.class_live enable row level security;
alter table public.class_live_tries enable row level security;
drop policy if exists trainer_all on public.class_live;
create policy trainer_all on public.class_live for all to authenticated using ((select public.is_trainer())) with check ((select public.is_trainer()));
revoke all on public.class_live, public.class_live_tries from anon, authenticated;
grant select, insert, update, delete on public.class_live to authenticated;

-- połączone aplikacje (tokeny OAuth, sekcja 33) tylko czytają
do $$
begin
  if to_regprocedure('public.block_oauth_writes()') is null then return; end if;
  drop trigger if exists zz_block_oauth_writes on public.class_live;
  create trigger zz_block_oauth_writes before insert or update or delete on public.class_live for each row execute function public.block_oauth_writes();
end $$;

-- Trener otwiera połączenie zajęć. Trwające zajęcia zachowują swój kod (ponowne otwarcie tylko przedłuża ważność).
create or replace function public.class_live_open(p_class_id text, p_group_id text, p_minutes int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r class_live%rowtype;
  v_code text;
  v_exp timestamptz := now() + make_interval(mins => least(greatest(coalesce(p_minutes, 90), 30), 480));
begin
  if auth.uid() is null or not is_trainer() then raise exception 'Brak dostępu' using errcode = '42501'; end if;
  if coalesce(p_class_id, '') = '' or length(p_class_id) > 200 then raise exception 'Nie ma takich zajęć'; end if;
  delete from class_live where expires_at < now() - interval '1 day';
  select * into r from class_live where class_id = p_class_id for update;
  if found and r.ended_at is null and r.expires_at > now() then
    update class_live set expires_at = greatest(expires_at, v_exp) where class_id = p_class_id;
    return jsonb_build_object('code', r.code);
  end if;
  loop
    -- gen_random_uuid() korzysta z silnego generatora losowego serwera
    v_code := (100000 + (('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 7))::bit(28)::int % 900000))::text;
    exit when not exists (select 1 from class_live where code = v_code and ended_at is null and expires_at > now());
  end loop;
  insert into class_live (class_id, group_id, code, token, expires_at)
  values (p_class_id, nullif(p_group_id, ''), v_code, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), v_exp)
  on conflict (class_id) do update
    set group_id = excluded.group_id, code = excluded.code, token = excluded.token, expires_at = excluded.expires_at,
        ended_at = null, pub = '{}'::jsonb, members = '{}'::jsonb, ticks = '{}'::jsonb, self = false, updated_at = now();
  return jsonb_build_object('code', v_code);
end $$;

-- Trener wysyła stan zajęć (nie rusza kolumny ticks) i dostaje to, co zapisali uczestnicy.
create or replace function public.class_live_push(p_class_id text, p_pub jsonb, p_members jsonb, p_self boolean, p_ended boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t jsonb;
begin
  if auth.uid() is null or not is_trainer() then raise exception 'Brak dostępu' using errcode = '42501'; end if;
  if jsonb_typeof(p_pub) is distinct from 'object' or jsonb_typeof(p_members) is distinct from 'object' then raise exception 'Zły zapis'; end if;
  update class_live
  set pub = p_pub, members = p_members, self = coalesce(p_self, false), updated_at = now(),
      ended_at = case when coalesce(p_ended, false) then now() else ended_at end
  where class_id = p_class_id and ended_at is null
  returning ticks into t;
  return jsonb_build_object('ticks', coalesce(t, '{}'::jsonb));
end $$;

-- Uczestnik: trwające zajęcia, w których jest na liście. Dostaje pub i WYŁĄCZNIE własny wycinek.
create or replace function public.class_live_me(p_client_id text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r class_live%rowtype;
  ts text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  if auth.uid() is null or p_client_id is null or not (p_client_id in (select my_client_ids())) then raise exception 'Brak dostępu' using errcode = '42501'; end if;
  select * into r from class_live
  where ended_at is null and expires_at > now() and members ? p_client_id
  order by updated_at desc limit 1;
  if not found then return null; end if;
  -- znacznik „telefon połączony”: najwyżej raz na 20 s (bez zapisu przy każdym odpytaniu)
  if coalesce((r.ticks -> p_client_id ->> 'seen')::timestamptz, 'epoch'::timestamptz) < now() - interval '20 seconds' then
    update class_live
    set ticks = jsonb_set(ticks, array[p_client_id], coalesce(ticks -> p_client_id, '{}'::jsonb) || jsonb_build_object('seen', ts), true)
    where class_id = r.class_id;
  end if;
  return jsonb_build_object(
    'classId', r.class_id, 'pub', r.pub, 'mine', r.members -> p_client_id, 'self', r.self,
    'ticks', coalesce(r.ticks -> p_client_id, '{}'::jsonb),
    'age', floor(extract(epoch from (clock_timestamp() - r.updated_at)) * 1000));
end $$;

-- Uczestnik odhacza własną serię (p_key), prosi o pomoc (p_help) albo zgłasza „za ciężko” (p_hard).
create or replace function public.class_live_tick(p_client_id text, p_class_id text, p_key text, p_on boolean, p_help boolean, p_hard boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  r class_live%rowtype;
  mine jsonb;
  t jsonb;
  ts text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  if auth.uid() is null or p_client_id is null or not (p_client_id in (select my_client_ids())) then raise exception 'Brak dostępu' using errcode = '42501'; end if;
  select * into r from class_live where class_id = p_class_id and ended_at is null and expires_at > now() for update;
  if not found then raise exception 'Zajęcia się skończyły'; end if;
  mine := r.members -> p_client_id;
  if mine is null or jsonb_typeof(mine) <> 'object' or mine ->> 'left' = 'true' then raise exception 'Brak dostępu' using errcode = '42501'; end if;
  t := coalesce(r.ticks -> p_client_id, '{}'::jsonb) || jsonb_build_object('seen', ts);
  if jsonb_typeof(t -> 'done') is distinct from 'object' then t := jsonb_set(t, '{done}', '{}'::jsonb, true); end if;
  if p_key is not null then
    if not r.self then raise exception 'Trener nie włączył samodzielnego odhaczania'; end if;
    if length(p_key) > 120 then raise exception 'Zły zapis'; end if;
    if coalesce(p_on, true) then
      -- tylko seria, którą trener właśnie otworzył dla TEJ osoby
      if not coalesce(jsonb_typeof(mine -> 'open') = 'array' and mine -> 'open' ? p_key, false) then raise exception 'Tej serii nie można teraz odhaczyć'; end if;
      if (select count(*) from jsonb_object_keys(t -> 'done')) >= 400 then raise exception 'Za dużo wpisów'; end if;
      t := jsonb_set(t, '{done}', (t -> 'done') || jsonb_build_object(p_key, ts), true);
    else
      t := jsonb_set(t, '{done}', (t -> 'done') - p_key, true);
    end if;
  end if;
  if p_help is not null then t := t || jsonb_build_object('help', case when p_help then ts end); end if;
  if p_hard is not null then t := t || jsonb_build_object('hard', case when p_hard then ts end); end if;
  update class_live set ticks = jsonb_set(ticks, array[p_client_id], t, true) where class_id = p_class_id;
end $$;

-- Ekran sali (bez logowania): kod z telefonu trenera → klucz połączenia. Błędne próby są liczone łącznie.
create or replace function public.class_live_join(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v text := regexp_replace(coalesce(p_code, ''), '\D', '', 'g');
  tok text;
begin
  if length(v) <> 6 then return null; end if;
  delete from class_live_tries where at < now() - interval '10 minutes';
  if (select count(*) from class_live_tries) >= 40 then raise exception 'Za dużo prób. Odczekaj kilka minut.'; end if;
  select token into tok from class_live where code = v and ended_at is null and expires_at > now() limit 1;
  if tok is null then
    insert into class_live_tries default values;
    return null;
  end if;
  return jsonb_build_object('token', tok);
end $$;

-- Ekran sali: samo pub (imiona, stacje, stoper). Po zakończeniu zajęć zostaje znacznik „ended” do końca ważności.
create or replace function public.class_live_screen(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'pub', pub || case when ended_at is not null then '{"ended": true}'::jsonb else '{}'::jsonb end,
    'age', floor(extract(epoch from (clock_timestamp() - updated_at)) * 1000))
  from class_live
  where length(coalesce(p_token, '')) >= 32 and token = p_token and expires_at > now()
  limit 1;
$$;

revoke all on function public.class_live_open(text, text, int), public.class_live_push(text, jsonb, jsonb, boolean, boolean),
  public.class_live_me(text), public.class_live_tick(text, text, text, boolean, boolean, boolean),
  public.class_live_join(text), public.class_live_screen(text) from public, anon, authenticated;
grant execute on function public.class_live_open(text, text, int), public.class_live_push(text, jsonb, jsonb, boolean, boolean),
  public.class_live_me(text), public.class_live_tick(text, text, text, boolean, boolean, boolean) to authenticated;
grant execute on function public.class_live_join(text), public.class_live_screen(text) to anon, authenticated;
notify pgrst, 'reload schema';

-- ============================================================================================================
-- 64. Notatka głosowa trenera po treningu (karta podopiecznego → Notatki; podsumowanie po treningu): nagranie
--     tylko dla trenera. Dotąd plik trafiał do koszyka „client-files”, do folderu podopiecznego
--     (<id podopiecznego>/glos-…), a ten folder podopieczny może czytać (sekcja 18). Od teraz aplikacja zapisuje
--     takie nagrania w osobnym folderze „trener-notatki/<id podopiecznego>/…”. Istniejące reguły (sekcje 18, 23,
--     28, 33, 35, 49) zostają bez zmian; ta sekcja dokłada jedną regułę OGRANICZAJĄCĄ (restrictive), czyli
--     niczego nie poluzowuje:
--       a) folder „trener-notatki/” w koszyku „client-files”: odczyt, zapis, zmiana i usuwanie tylko dla trenera;
--       b) starsze nagrania, które leżą jeszcze w folderze podopiecznego: plik, do którego odnośnik jest w
--          notatkach trenera (trainer_notes), też jest tylko dla trenera (podopieczny i współpracownik go nie
--          odczytają, nie nadpiszą i nie usuną). Zwykłe pliki podopiecznego i załączniki rozmowy działają jak dotąd.
--     Wymaga sekcji 15 (trainer_notes), 18 (koszyk) i 49 (is_trainer). Można uruchomić ponownie.
-- ============================================================================================================
create index if not exists trainer_notes_client_id_idx on public.trainer_notes (client_id);

-- Czy plik „client-files/<p_name>” jest załącznikiem prywatnej notatki trenera (odnośnik „sb:<ścieżka>” w trainer_notes).
create or replace function public.trainer_private_file(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(p_name, '') <> '' and strpos(p_name, '"') = 0 and exists (
    select 1 from trainer_notes n
    where n.client_id = split_part(p_name, '/', 1)
      and strpos(n.data::text, '"sb:' || p_name || '"') > 0);
$$;
revoke all on function public.trainer_private_file(text) from public, anon;
grant execute on function public.trainer_private_file(text) to authenticated;

drop policy if exists client_files_trainer_private on storage.objects;
create policy client_files_trainer_private on storage.objects as restrictive for all to authenticated
  using (
    bucket_id <> 'client-files'
    or (select public.is_trainer())
    or (coalesce((storage.foldername(name))[1], '') <> 'trener-notatki' and not public.trainer_private_file(name)))
  with check (
    bucket_id <> 'client-files'
    or (select public.is_trainer())
    or (coalesce((storage.foldername(name))[1], '') <> 'trener-notatki' and not public.trainer_private_file(name)));

-- -------------------------------------------------------------------------------------------------------------
-- 65. (styczeń 2027) Przypomnienie o ważności pakietu, „Twoje polecenia” i inny poziom zajęć.
--     a) auto_fill: nowe pole {data} w treści automatycznych wiadomości. Reszta bez zmian (kopia z sekcji 41).
--     b) auto_messages_run: nowa reguła „pkgExpiry” (Kończy się ważność pakietu). Ten sam mechanizm co pozostałe:
--        wyłącznik w Ustawieniach (auto_message_rules, domyślnie wyłączona), dziennik auto_message_log (raz na
--        pakiet), jedna wiadomość dziennie na osobę, przerwa na czas urlopu trenera. Dodatkowo słucha przełącznika
--        „Przypomnij 7 dni przed końcem” (clients.data.pkgRemind). Reszta bez zmian (kopia z sekcji 41).
--     c) client_referrals: podopieczny widzi, kogo polecił: wyłącznie imię i stan „zgłoszenie” albo „trenuje”,
--        wyłącznie zgłoszenia z jego własnym kodem polecenia. Bez telefonu, e-maila, celu, notatek i dat.
--     d) client_class_signup: zapis na zajęcia o innym poziomie niż grupa podopiecznego jest zatrzymany (dopisuje
--        trener). Nie dotyczy zajęć bez poziomu i „każdy poziom”, własnej grupy, osób bez grupy z poziomem i osób,
--        które już były na liście. Reszta bez zmian (kopia z sekcji 62).
--     Nie ma tu nowych tabel ani reguł dostępu. Wymaga sekcji 25, 29, 41, 43 i 62. Można uruchomić ponownie.
-- -------------------------------------------------------------------------------------------------------------
create or replace function public.auto_fill(tpl text, vars jsonb) returns text
language plpgsql immutable set search_path = public, extensions as $$
declare t text := coalesce(tpl, ''); f record;
begin
  for f in select * from (values ('imię', 'imi[eę]'), ('dni', 'dni'), ('ćwiczenie', '[cć]wiczenie'), ('wynik', 'wynik'),
                                 ('zostało', 'zosta[lł]o'), ('liczba', 'liczba'), ('miesiące', 'miesi[aą]ce'), ('treningi', 'treningi'), ('data', 'data')) x(k, re) loop
    if vars ? f.k then
      t := regexp_replace(t, '\{\s*' || f.re || '\s*\}', replace(vars ->> f.k, '\', '\\'), 'gi');
    end if;
  end loop;
  return trim(t);
end $$;

create or replace function public.auto_messages_run() returns int
language plpgsql security definer set search_path = public as $$
declare
  today date := (now() at time zone 'Europe/Warsaw')::date;
  win date := today - 2;
  rules jsonb;
  c record; s record; e jsonb; ex jsonb;
  cand jsonb; x jsonb;
  nm text; paused boolean; n int; first_date date; last_date date; d int; xd int; m int; mdate date;
  best jsonb; v numeric; b numeric; rec_day date; rec_sid text; rec_name text; rec_gain numeric; rec_load numeric; rec_reps numeric; rec_e1 numeric;
  pk_total numeric; pk_used int; pk_left int; pk_id text; pk_to date;
  an_start date; an_m int; an_n int; an_months int[];
  sent int := 0;
  on_ text[];
begin
  select r.data -> 'rules' into rules from auto_message_rules r where r.id = 'rules';
  if rules is null then return 0; end if;
  select coalesce(array_agg(k), '{}') into on_ from jsonb_object_keys(rules) k
  where (rules -> k ->> 'on') = 'true' and length(trim(coalesce(rules -> k ->> 'text', ''))) > 0;
  if cardinality(on_) = 0 then return 0; end if;

  for c in
    select cl.id, cl.data from clients cl
    where coalesce(cl.data ->> 'status', 'aktywny') <> 'zakończony'
      and length(trim(coalesce(cl.email, cl.data ->> 'email', ''))) > 0
      -- najwyżej jedna automatyczna wiadomość dziennie
      and not exists (select 1 from auto_message_log l where l.client_id = cl.id and (l.at at time zone 'Europe/Warsaw')::date = today)
  loop
   begin -- błąd u jednego podopiecznego nie zatrzymuje pozostałych
    nm := coalesce(nullif(split_part(trim(c.data ->> 'name'), ' ', 1), ''), 'Cześć');
    paused := (c.data ->> 'status') = 'pauza';
    cand := '[]'::jsonb; -- w kolejności: urodziny, pierwszy, N-ty, rocznica, rekord, pakiet, ważność pakietu, przerwa

    -- (e) urodziny
    if 'birthday' = any (on_) and (c.data ->> 'dob') ~ '^\d{4}-\d{2}-\d{2}'
       and (substr(c.data ->> 'dob', 6, 5) = to_char(today, 'MM-DD')
            or (substr(c.data ->> 'dob', 6, 5) = '02-29' and to_char(today, 'MM-DD') = '02-28'
                and extract(day from (date_trunc('year', today) + interval '1 month 28 days')::date) <> 29)) then
      cand := cand || jsonb_build_array(jsonb_build_object('kind', 'birthday', 'key', extract(year from today)::text, 'vars', '{}'::jsonb));
    end if;

    if not paused then
      select count(*), min((data ->> 'date')::date), max((data ->> 'date')::date) into n, first_date, last_date
      from sessions where client_id = c.id and (data ->> 'date') ~ '^\d{4}-\d{2}-\d{2}$' and (data ->> 'date')::date <= today;

      -- (a) pierwszy trening
      if 'first' = any (on_) and n >= 1 and first_date >= win then
        cand := cand || jsonb_build_array(jsonb_build_object('kind', 'first', 'key', 'first', 'vars', '{}'::jsonb));
      end if;

      -- (f) N-ty trening (największy próg, którego trening wypadł w ostatnich 2 dniach)
      if 'milestone' = any (on_) and n >= 2 then
        for m in select y::int from jsonb_array_elements_text(case when jsonb_typeof(rules #> '{milestone,counts}') = 'array' then rules #> '{milestone,counts}' else '[10,25,50,100]'::jsonb end) y
                 where y ~ '^\d{1,4}$' and y::int between 2 and 1000 order by y::int desc loop
          continue when n < m;
          select (data ->> 'date')::date into mdate from sessions
          where client_id = c.id and (data ->> 'date') ~ '^\d{4}-\d{2}-\d{2}$' and (data ->> 'date')::date <= today
          order by data ->> 'date', coalesce(data ->> 'createdAt', ''), id offset m - 1 limit 1;
          if mdate >= win then
            cand := cand || jsonb_build_array(jsonb_build_object('kind', 'milestone', 'key', m::text, 'vars', jsonb_build_object('liczba', m)));
            exit;
          end if;
        end loop;
      end if;

      -- (g) rocznica współpracy: progi z reguły (domyślnie 3, 6, 12 miesięcy), potem co 12 miesięcy (24, 36…);
      --     dzień rocznicy w ostatnich 2 dniach; początek: startDate z profilu, a bez niej pierwszy trening; klucz = miesiące
      if 'anniversary' = any (on_) and n >= 1 then
        begin
          an_start := case when coalesce(c.data ->> 'startDate', '') ~ '^\d{4}-\d{2}-\d{2}' then substr(c.data ->> 'startDate', 1, 10)::date else first_date end;
        exception when others then an_start := first_date; -- zła data w profilu
        end;
        an_m := null;
        if an_start < today then
          an_months := array(select distinct y::int from jsonb_array_elements_text(case when jsonb_typeof(rules #> '{anniversary,months}') = 'array' then rules #> '{anniversary,months}' else '[]'::jsonb end) y
                             where y ~ '^\d{1,2}$' and y::int between 1 and 12);
          if cardinality(an_months) = 0 then an_months := array[3, 6, 12]; end if;
          for m in
            select t.y from (
              select unnest(an_months) y
              union
              select g from generate_series(24, extract(year from age(today, an_start))::int * 12 + extract(month from age(today, an_start))::int + 1, 12) g
            ) t order by t.y desc
          loop
            if (an_start + make_interval(months => m))::date between win and today then an_m := m; exit; end if;
          end loop;
          if an_m is not null then
            select count(*) into an_n from sessions
            where client_id = c.id and (data ->> 'date') ~ '^\d{4}-\d{2}-\d{2}$' and (data ->> 'date')::date between an_start and today;
            cand := cand || jsonb_build_array(jsonb_build_object('kind', 'anniversary', 'key', an_m::text,
              'vars', jsonb_build_object('miesiące', auto_months_text(an_m), 'treningi', auto_treningi(an_n))));
          end if;
        end if;
      end if;

      -- (c) rekord: e1RM wyższy o > 0,05 kg niż najlepszy wcześniejszy; najnowszy trening z ostatnich 2 dni
      if 'record' = any (on_) and n >= 2
         and not exists (select 1 from auto_message_log l where l.client_id = c.id and l.kind = 'record' and l.at > now() - interval '2 days') then
        best := '{}'::jsonb; rec_day := null; rec_gain := null;
        for s in select id, data from sessions
                 where client_id = c.id and (data ->> 'date') ~ '^\d{4}-\d{2}-\d{2}$' and (data ->> 'date')::date <= today
                 order by data ->> 'date', coalesce(data ->> 'createdAt', ''), id loop
          for e in select y from jsonb_array_elements(case when jsonb_typeof(s.data -> 'exercises') = 'array' then s.data -> 'exercises' else '[]'::jsonb end) y loop
            continue when jsonb_typeof(e -> 'name') is distinct from 'string';
            ex := auto_ex(e);
            continue when ex is null;
            v := (ex ->> 'e1')::numeric;
            b := (best ->> (e ->> 'name'))::numeric;
            if b is not null and v > b + 0.05 and (s.data ->> 'date')::date >= win
               and (rec_day is null or (s.data ->> 'date')::date > rec_day or ((s.data ->> 'date')::date = rec_day and v - b > rec_gain)) then
              rec_day := (s.data ->> 'date')::date; rec_sid := s.id; rec_name := e ->> 'name'; rec_gain := v - b;
              rec_load := (ex ->> 'load')::numeric; rec_reps := (ex ->> 'reps')::numeric; rec_e1 := v;
            end if;
            if b is null or v > b then best := best || jsonb_build_object(e ->> 'name', v); end if;
          end loop;
        end loop;
        if rec_day is not null then
          cand := cand || jsonb_build_array(jsonb_build_object('kind', 'record', 'key', rec_sid, 'vars', jsonb_build_object(
            'ćwiczenie', rec_name,
            'wynik', case when coalesce(rec_load, 0) > 0
                          then auto_fmt(rec_load) || ' kg' || case when coalesce(rec_reps, 0) > 0 then ' × ' || floor(rec_reps)::int else '' end
                          else 'szac. 1RM ' || auto_fmt(round(rec_e1, 1)) || ' kg' end)));
        end if;
      end if;

      -- (d) pakiet: zostało od 1 do N treningów (raz na pakiet = ostatnią płatność „pakiet”)
      if 'package' = any (on_) and jsonb_typeof(c.data -> 'payments') = 'array' then
        select sum(coalesce(auto_num(p -> 'sessions'), 0)) into pk_total from jsonb_array_elements(c.data -> 'payments') p where p ->> 'type' = 'pakiet';
        if pk_total is not null then
          select coalesce(nullif(p ->> 'id', ''), p ->> 'date') into pk_id from jsonb_array_elements(c.data -> 'payments') with ordinality t(p, ord)
          where p ->> 'type' = 'pakiet' order by coalesce(p ->> 'date', '') desc, ord limit 1;
          select count(*) into pk_used from sessions where client_id = c.id and data ->> 'charge' = 'pakiet';
          pk_used := pk_used + case when jsonb_typeof(c.data -> 'noShowCharges') = 'array' then jsonb_array_length(c.data -> 'noShowCharges') else 0 end;
          pk_left := (pk_total - pk_used)::int;
          xd := coalesce(case when (rules #>> '{package,left}') ~ '^\d{1,2}$' then (rules #>> '{package,left}')::int end, 2);
          if pk_left between 1 and least(greatest(xd, 1), 10) and pk_id is not null then
            cand := cand || jsonb_build_array(jsonb_build_object('kind', 'package', 'key', pk_id, 'vars', jsonb_build_object('zostało', auto_treningi(pk_left))));
          end if;
        end if;
      end if;

      -- (h) ważność pakietu (sekcja 65): ostatni pakiet traci ważność w ciągu 7 dni, a zostały w nim treningi.
      --     Raz na pakiet. Nie idzie, gdy trener wyłączył „Przypomnij 7 dni przed końcem” (clients.data.pkgRemind)
      --     ani gdy podopieczny rozlicza się inaczej niż pakietem.
      if 'pkgExpiry' = any (on_) and jsonb_typeof(c.data -> 'payments') = 'array'
         and coalesce(c.data ->> 'pkgRemind', 'true') <> 'false' and coalesce(nullif(c.data ->> 'billing', ''), 'pakiet') = 'pakiet' then
        pk_id := null; pk_to := null;
        begin
          select coalesce(nullif(p ->> 'id', ''), p ->> 'date'), case when (p ->> 'validTo') ~ '^\d{4}-\d{2}-\d{2}$' then (p ->> 'validTo')::date end
          into pk_id, pk_to from jsonb_array_elements(c.data -> 'payments') with ordinality t(p, ord)
          where p ->> 'type' = 'pakiet' order by coalesce(p ->> 'date', '') desc, ord limit 1;
        exception when others then pk_to := null; -- zła data (np. 31 lutego)
        end;
        if pk_id is not null and pk_to between today and today + 7 then
          select sum(coalesce(auto_num(p -> 'sessions'), 0)) into pk_total from jsonb_array_elements(c.data -> 'payments') p where p ->> 'type' = 'pakiet';
          select count(*) into pk_used from sessions where client_id = c.id and data ->> 'charge' = 'pakiet';
          pk_used := pk_used + case when jsonb_typeof(c.data -> 'noShowCharges') = 'array' then jsonb_array_length(c.data -> 'noShowCharges') else 0 end;
          pk_left := (pk_total - pk_used)::int;
          if pk_left >= 1 then
            cand := cand || jsonb_build_array(jsonb_build_object('kind', 'pkgExpiry', 'key', pk_id, 'vars', jsonb_build_object(
              'data', to_char(pk_to, 'DD.MM'), 'dni', pk_to - today, 'zostało', auto_treningi(pk_left))));
          end if;
        end if;
      end if;

      -- (b) X dni bez treningu (od X do X + 30 dni), bez zgłoszonej nieobecności w ostatnich X dniach
      --     (clients.data.absences z sekcji 26: od–do włącznie; to < from = odwołana)
      xd := coalesce(case when (rules #>> '{inactive,days}') ~ '^\d{1,3}$' then (rules #>> '{inactive,days}')::int end, 7);
      xd := least(greatest(xd, 3), 90);
      if 'inactive' = any (on_) and n >= 1
         and not exists (
           select 1 from jsonb_array_elements(case when jsonb_typeof(c.data -> 'absences') = 'array' then c.data -> 'absences' else '[]'::jsonb end) a
           where (a ->> 'from') ~ '^\d{4}-\d{2}-\d{2}$' and (a ->> 'to') ~ '^\d{4}-\d{2}-\d{2}$'
             and (a ->> 'to') >= (a ->> 'from') and (a ->> 'from')::date <= today and (a ->> 'to')::date >= today - xd + 1) then
        d := today - last_date;
        if d >= xd and d <= xd + 30 then
          cand := cand || jsonb_build_array(jsonb_build_object('kind', 'inactive', 'key', last_date::text, 'vars', jsonb_build_object('dni', d)));
        end if;
      end if;
    end if;

    -- pierwsza niewysłana (wg kolejności) — jedna na podopiecznego
    for x in select y from jsonb_array_elements(cand) y loop
      if not exists (select 1 from auto_message_log l where l.client_id = c.id and l.kind = x ->> 'kind' and l.key = x ->> 'key') then
        if auto_message_deliver(c.id, x ->> 'kind', x ->> 'key',
             auto_fill(rules -> (x ->> 'kind') ->> 'text', jsonb_build_object('imię', nm) || (x -> 'vars'))) then
          sent := sent + 1;
        end if;
        exit;
      end if;
    end loop;
   exception when others then
    raise warning 'auto_messages_run (%): %', c.id, sqlerrm;
   end;
  end loop;
  return sent;
end $$;
revoke all on function public.auto_messages_run() from public, anon, authenticated;

-- Kod polecenia podopiecznego: to samo liczy aplikacja (lib/referral.ts: refCode), np. „kacper-3f2a”.
create or replace function public.ref_code(p_id text, p_name text) returns text
language plpgsql immutable set search_path = public as $$
declare
  h bigint := 0;
  f text := split_part(regexp_replace(regexp_replace(coalesce(p_name, ''), '^\s+', ''), '\s+', ' ', 'g'), ' ', 1);
  b text := '';
begin
  for i in 1..length(coalesce(p_id, '')) loop
    h := (h * 31 + ascii(substr(p_id, i, 1))) % 4294967296;
  end loop;
  loop
    b := substr('0123456789abcdefghijklmnopqrstuvwxyz', (h % 36)::int + 1, 1) || b;
    h := h / 36;
    exit when h = 0;
  end loop;
  if f = '' then f := 'znajomy'; end if;
  f := left(regexp_replace(lower(replace(replace(normalize(f, NFD), 'ł', 'l'), 'Ł', 'l')), '[^a-z0-9]+', '', 'g'), 16);
  return case when f = '' then 'znajomy' else f end || '-' || lpad(left(b, 4), 4, '0');
end $$;
revoke all on function public.ref_code(text, text) from public, anon, authenticated;

-- „Twoje polecenia”: tylko własny podopieczny (my_client_ids), tylko zgłoszenia z dopiskiem „Poleca: <jego kod>”.
create or replace function public.client_referrals(p_client_id text) returns table (name text, state text)
language plpgsql stable security definer set search_path = public as $$
declare v_code text;
begin
  if auth.uid() is null or p_client_id is null or not (p_client_id in (select my_client_ids())) then raise exception 'Brak dostępu'; end if;
  select ref_code(c.id, c.data ->> 'name') into v_code from clients c where c.id = p_client_id;
  if v_code is null then return; end if;
  return query
    select left(split_part(regexp_replace(btrim(l.name), '\s+', ' ', 'g'), ' ', 1), 40),
           case when l.status = 'podopieczny' then 'trenuje' else 'zgłoszenie' end
    from leads l
    where l.source = 'polecenie'
      and btrim(substring(coalesce(l.note, '') || E'\n' || coalesce(l.message, '') from 'Poleca:\s*([^\n]+)')) = v_code
    order by l.created_at desc
    limit 50;
end $$;
revoke all on function public.client_referrals(text) from public, anon;
grant execute on function public.client_referrals(text) to authenticated;

create or replace function public.client_class_signup(p_client_id text, p_class_id text, p_group_id text, p_date text, p_time text, p_on boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c group_classes%rowtype;
  g jsonb;       -- grupa zajęć (null = zajęcia bez stałej grupy)
  gg jsonb;      -- grupa do liczenia listy (tylko gdy zajęcia są tej grupy)
  v_id text;
  sig jsonb;
  ro jsonb;
  cur text;
  member boolean;
  cap int;
  wid text;
  changed boolean := false;
  lvl text;      -- sekcja 65: poziom zajęć
  ts text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  -- tożsamość: tylko zalogowany podopieczny i tylko swoje id (trener zapisuje wiersz zwykłą drogą)
  if auth.uid() is null or p_client_id is null or p_on is null or not (p_client_id in (select my_client_ids())) then raise exception 'Brak dostępu'; end if;
  if exists (select 1 from clients where id = p_client_id and data ->> 'status' = 'zakończony') then raise exception 'Współpraca zakończona'; end if;
  if coalesce(p_class_id, '') = '' and (p_group_id is null or coalesce(p_date, '') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(p_time, '') !~ '^\d{2}:\d{2}$') then
    raise exception 'Nie ma takich zajęć';
  end if;
  v_id := coalesce(nullif(p_class_id, ''), 'gc-' || p_group_id || '-' || p_date || '-' || replace(p_time, ':', ''));
  if length(v_id) > 200 then raise exception 'Nie ma takich zajęć'; end if;
  -- jedna zmiana naraz na jednych zajęciach (limit miejsc), także gdy wiersza jeszcze nie ma
  perform pg_advisory_xact_lock(hashtext('group_class:' || v_id));
  select * into c from group_classes where id = v_id for update;
  if not found then
    -- termin stałej grupy bez wiersza: wolno go założyć tylko, gdy grupa naprawdę ma taki stały termin
    if p_group_id is null or coalesce(p_date, '') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(p_time, '') !~ '^\d{2}:\d{2}$'
       or v_id <> 'gc-' || p_group_id || '-' || p_date || '-' || replace(p_time, ':', '') then
      raise exception 'Nie ma takich zajęć';
    end if;
    select data into g from groups where id = p_group_id;
    if g is null or coalesce(g ->> 'archived', 'false') = 'true' or coalesce(g ->> 'since', '') > p_date
       or not exists (
         select 1 from jsonb_array_elements(case when jsonb_typeof(g -> 'slots') = 'array' then g -> 'slots' else '[]'::jsonb end) s
         where jsonb_typeof(s -> 'day') = 'number' and (s ->> 'day')::numeric = extract(isodow from p_date::date) and s ->> 'time' = p_time) then
      raise exception 'Nie ma takich zajęć';
    end if;
    c.id := v_id;
    c.group_id := p_group_id;
    c.date := p_date::date;
    c.rpc := '[]'::jsonb;
    c.data := jsonb_strip_nulls(jsonb_build_object(
      'id', v_id, 'groupId', p_group_id, 'name', g -> 'name', 'date', p_date, 'time', p_time,
      'duration', (select s -> 'duration' from jsonb_array_elements(g -> 'slots') s where (s ->> 'day')::numeric = extract(isodow from p_date::date) and s ->> 'time' = p_time limit 1),
      'locationId', g -> 'locationId', 'level', g -> 'level', 'signups', '[]'::jsonb));
  elsif c.group_id is not null then
    select data into g from groups where id = c.group_id;
  end if;
  if g is not null and c.data ->> 'groupId' = g ->> 'id' then gg := g; end if;
  member := coalesce(gg is not null and jsonb_typeof(gg -> 'memberIds') = 'array' and gg -> 'memberIds' ? p_client_id
            and coalesce(gg -> 'joined' ->> p_client_id, '') <= c.data ->> 'date', false);
  sig := group_class_signups(c.data, c.rpc);
  cur := (select x ->> 'status' from jsonb_array_elements(sig) x where x ->> 'clientId' = p_client_id limit 1);
  -- wolno: członek grupy, osoba już zapisana, grupa z otwartymi zapisami albo otwarte zajęcia bez grupy
  -- (coalesce: brak pola „open” daje NULL, a „not NULL” nie zatrzymałoby zapisu)
  if not coalesce(member or cur is not null
          or (g is not null and coalesce(g ->> 'open', '') = 'true' and coalesce(g ->> 'archived', 'false') <> 'true')
          or (c.group_id is null and coalesce(c.data ->> 'open', '') = 'true'), false) then
    raise exception 'Brak dostępu';
  end if;
  if c.data ->> 'cancelled' = 'true' then raise exception 'Te zajęcia są odwołane'; end if;
  if coalesce(c.data ->> 'date', '') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(c.data ->> 'time', '') !~ '^\d{1,2}:\d{2}$' then raise exception 'Nie ma takich zajęć'; end if;
  if ((c.data ->> 'date') || ' ' || (c.data ->> 'time'))::timestamp at time zone 'Europe/Warsaw' <= now() then raise exception 'Te zajęcia już się zaczęły'; end if;
  cap := coalesce(
    case when jsonb_typeof(c.data -> 'capacity') = 'number' then (c.data ->> 'capacity')::numeric::int end,
    case when jsonb_typeof(g -> 'capacity') = 'number' then (g ->> 'capacity')::numeric::int end, 8);
  if member then cur := case when cur = 'out' then 'out' else 'in' end; else cur := coalesce(cur, 'none'); end if;
  -- sekcja 65: zajęcia na innym poziomie niż grupa podopiecznego wymagają zgody trenera (trener dopisuje go sam)
  if p_on and cur = 'none' then
    lvl := lower(btrim(coalesce(c.data ->> 'level', g ->> 'level', '')));
    if lvl not in ('', 'każdy poziom') and exists (
         select 1 from groups gr
         where coalesce(gr.data ->> 'archived', 'false') <> 'true' and jsonb_typeof(gr.data -> 'memberIds') = 'array' and gr.data -> 'memberIds' ? p_client_id
           and lower(btrim(coalesce(gr.data ->> 'level', ''))) not in ('', 'każdy poziom'))
       and not exists (
         select 1 from groups gr
         where coalesce(gr.data ->> 'archived', 'false') <> 'true' and jsonb_typeof(gr.data -> 'memberIds') = 'array' and gr.data -> 'memberIds' ? p_client_id
           and lower(btrim(coalesce(gr.data ->> 'level', ''))) = lvl) then
      raise exception 'To zajęcia na innym poziomie. Zapytaj trenera';
    end if;
  end if;

  if p_on and cur not in ('in', 'wait') then
    ro := group_class_roster(gg, c.data ->> 'date', coalesce((select jsonb_agg(x) from jsonb_array_elements(sig) x where x ->> 'clientId' <> p_client_id), '[]'::jsonb));
    c.rpc := coalesce((select jsonb_agg(x) from jsonb_array_elements(c.rpc) x where x ->> 'clientId' <> p_client_id), '[]'::jsonb)
             || jsonb_build_array(jsonb_build_object('clientId', p_client_id, 'status', case when member or jsonb_array_length(ro -> 'in') < cap then 'in' else 'wait' end, 'at', ts, 'by', 'client'));
    changed := true;
  elsif not p_on and cur in ('in', 'wait') then
    c.rpc := coalesce((select jsonb_agg(x) from jsonb_array_elements(c.rpc) x where x ->> 'clientId' <> p_client_id), '[]'::jsonb)
             || jsonb_build_array(jsonb_build_object('clientId', p_client_id, 'status', 'out', 'at', ts, 'by', 'client'));
    changed := true;
    -- zwolnione miejsce: pierwsza osoba z listy rezerwowej wchodzi na listę
    for i in 1..50 loop
      ro := group_class_roster(gg, c.data ->> 'date', group_class_signups(c.data, c.rpc));
      exit when jsonb_array_length(ro -> 'in') >= cap or jsonb_array_length(ro -> 'wait') = 0;
      wid := ro -> 'wait' ->> 0;
      c.rpc := coalesce((select jsonb_agg(x) from jsonb_array_elements(c.rpc) x where x ->> 'clientId' <> wid), '[]'::jsonb)
               || jsonb_build_array(jsonb_build_object('clientId', wid, 'status', 'in', 'at', ts, 'by', 'client'));
    end loop;
  end if;
  if changed then
    insert into group_classes (id, group_id, date, data, rpc, updated_at) values (c.id, c.group_id, c.date, c.data, c.rpc, now())
    on conflict (id) do update set rpc = excluded.rpc, updated_at = now();
  end if;
  return group_class_member_view(c.data, c.rpc, g, p_client_id);
end $$;
revoke all on function public.client_class_signup(text, text, text, text, text, boolean) from public, anon;
grant execute on function public.client_class_signup(text, text, text, text, text, boolean) to authenticated;

notify pgrst, 'reload schema';

-- ------------------------------------------------------------------------------------------------------------
-- 69. (styczeń 2027) Zgodność pliku z bazą i zapisy ze starszej kopii.
--     Sekcja „30. Własne pytania w raporcie tygodniowym i reakcje trenera” opisywała zmiany zrobione tylko w bazie
--     (migracje „report_answers_and_inbox_react” i „session_coach_react_guard_push”). Plik miał starsze definicje, więc
--     uruchomienie go jeszcze raz cofnęłoby te zmiany: znikałyby odpowiedzi na pytania trenera i reakcje na wiadomości.
--     a) save_client_entry: raport tygodniowy zachowuje odpowiedzi na własne pytania trenera (answers);
--     b) guard_client_owned: reakcja trenera na wiadomość (inbox.react) zapisuje się i daje się zdjąć;
--     c) guard_client_session: reakcję na trening (coachReact) ustawia tylko trener. Nowe: zapis podopiecznego ze starszej
--        kopii (np. ból rano) nie kasuje komentarzy trenera przy seriach, a zapis trenera nie kasuje wpisu „ból rano” (painNext);
--     d) push_on_sessions: powiadomienie „Trener zareagował …”, gdy trener dał samą reakcję bez komentarza.
--     Uprawnień nie zmienia. Można uruchomić wiele razy.
-- ------------------------------------------------------------------------------------------------------------
create or replace function public.save_client_entry(p_client_id text, p_kind text, p_entry jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  trainer boolean := is_trainer();
  e jsonb;
  old_e jsonb;
  ans jsonb;
  key text;
  keyval text;
  k text;
  v numeric;
  lo numeric;
  hi numeric;
begin
  perform set_config('fitowa.rpc', '1', true); -- zapis przez funkcję podopiecznego (patrz guard_client_owned)
  if not (trainer or p_client_id in (select my_client_ids())) then raise exception 'Brak dostępu'; end if;
  if jsonb_typeof(p_entry) is distinct from 'object' then raise exception 'Nieprawidłowy wpis'; end if;
  key := case p_kind when 'dayLog' then 'date' when 'weeklyReports' then 'id' when 'progressPhotos' then 'id'
                      when 'absences' then 'id' when 'exNotes' then 'id' end;
  if key is null then raise exception 'Nieznany rodzaj wpisu: %', p_kind; end if;
  keyval := p_entry ->> key;
  if key = 'id' and (coalesce(keyval, '') = '' or length(keyval) > 64) then raise exception 'Brak id wpisu'; end if;
  -- dotychczasowy wpis o tym samym kluczu (poprawka) — zostają z niego pola trenera
  select x into old_e from clients c,
    jsonb_array_elements(case when jsonb_typeof(c.data -> p_kind) = 'array' then c.data -> p_kind else '[]'::jsonb end) x
  where c.id = p_client_id and x ->> key = keyval limit 1;

  if p_kind = 'weeklyReports' then
    if coalesce(p_entry ->> 'week', '') !~ '^\d{4}-\d{2}-\d{2}$' or (p_entry ->> 'week')::date > current_date + 7
       or (p_entry ->> 'week')::date < date '2000-01-01' then raise exception 'Zły tydzień'; end if;
    e := jsonb_build_object('id', keyval, 'week', p_entry ->> 'week', 'at', coalesce(old_e -> 'at', to_jsonb(now())));
    foreach k in array array['sleep', 'stress', 'energy', 'adherence', 'weight', 'steps'] loop
      if p_entry ? k and jsonb_typeof(p_entry -> k) <> 'null' then
        if jsonb_typeof(p_entry -> k) <> 'number' then raise exception 'Zła wartość: %', k; end if;
        v := (p_entry ->> k)::numeric;
        lo := case k when 'weight' then 20 when 'steps' then 0 else 1 end;
        hi := case k when 'weight' then 400 when 'steps' then 100000 else 5 end;
        if v < lo or v > hi then raise exception 'Zła wartość: %', k; end if;
        e := e || jsonb_build_object(k, v);
      end if;
    end loop;
    if length(coalesce(p_entry ->> 'comment', '')) > 2000 then raise exception 'Komentarz za długi (najwyżej 2000 znaków)'; end if;
    if length(trim(coalesce(p_entry ->> 'comment', ''))) > 0 then e := e || jsonb_build_object('comment', p_entry ->> 'comment'); end if;
    -- odpowiedzi na własne pytania trenera: [{q, a}], najwyżej 10; pytanie zapisane razem z odpowiedzią
    if jsonb_typeof(p_entry -> 'answers') = 'array' then
      ans := (select jsonb_agg(jsonb_build_object('q', left(x ->> 'q', 200), 'a', left(x ->> 'a', 1000)) order by ord)
              from (select x, ord from jsonb_array_elements(p_entry -> 'answers') with ordinality t(x, ord)
                    where jsonb_typeof(x) = 'object' and btrim(coalesce(x ->> 'q', '')) <> '' and btrim(coalesce(x ->> 'a', '')) <> ''
                    order by ord limit 10) s);
      if ans is not null then e := e || jsonb_build_object('answers', ans); end if;
    end if;
    if jsonb_typeof(p_entry -> 'photoIds') = 'array' then
      if jsonb_array_length(p_entry -> 'photoIds') > 3 then raise exception 'Najwyżej 3 zdjęcia w raporcie'; end if;
      e := e || jsonb_build_object('photoIds', coalesce((select jsonb_agg(left(x #>> '{}', 64)) from jsonb_array_elements(p_entry -> 'photoIds') x
                                                         where jsonb_typeof(x) = 'string'), '[]'::jsonb));
    end if;
    -- pola trenera: trener ustawia je sam, podopieczny ich nie zmienia (zostają z poprzedniej wersji raportu)
    e := e || jsonb_strip_nulls(jsonb_build_object(
      'seenAt', case when trainer then left(p_entry ->> 'seenAt', 40) else old_e ->> 'seenAt' end,
      'coachNote', case when trainer then left(p_entry ->> 'coachNote', 2000) else old_e ->> 'coachNote' end));

  elsif p_kind = 'progressPhotos' then
    if coalesce(p_entry ->> 'date', '') !~ '^\d{4}-\d{2}-\d{2}$' or (p_entry ->> 'date')::date > current_date + 1 then raise exception 'Zła data'; end if;
    -- tylko plik z folderu tego podopiecznego w magazynie albo z pamięci przeglądarki
    if length(coalesce(p_entry ->> 'ref', '')) > 300
       or not ((p_entry ->> 'ref') like 'sb:' || p_client_id || '/%' or (p_entry ->> 'ref') like 'idb:%')
       or (p_entry ->> 'ref') like '%..%' then raise exception 'Zły plik zdjęcia'; end if;
    if coalesce(p_entry ->> 'pose', '') not in ('przód', 'bok', 'tył', 'inne') then raise exception 'Zła poza'; end if;
    e := jsonb_build_object('id', keyval, 'date', p_entry ->> 'date', 'ref', p_entry ->> 'ref', 'pose', p_entry ->> 'pose',
                            'at', coalesce(old_e -> 'at', to_jsonb(now())));
    if (case when trainer then (p_entry ->> 'hidden') else (old_e ->> 'hidden') end) = 'true' then
      e := e || '{"hidden": true}'::jsonb;
    end if;

  elsif p_kind = 'absences' then
    -- nieobecność: od–do (włącznie), powód, notatka; to < from = odwołana („Wracam wcześniej” w dniu startu)
    if coalesce(p_entry ->> 'from', '') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(p_entry ->> 'to', '') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Zła data'; end if;
    if (p_entry ->> 'from')::date < current_date - 400 or (p_entry ->> 'from')::date > current_date + 400 then raise exception 'Zła data'; end if;
    if (p_entry ->> 'to')::date < (p_entry ->> 'from')::date - 1 or (p_entry ->> 'to')::date > (p_entry ->> 'from')::date + 366 then raise exception 'Zły zakres dat'; end if;
    if coalesce(p_entry ->> 'reason', '') not in ('urlop', 'choroba', 'kontuzja', 'inne') then raise exception 'Zły powód'; end if;
    e := jsonb_build_object('id', keyval, 'from', p_entry ->> 'from', 'to', p_entry ->> 'to', 'reason', p_entry ->> 'reason',
                            'at', coalesce(old_e -> 'at', to_jsonb(now())));
    if length(trim(coalesce(p_entry ->> 'note', ''))) > 0 then e := e || jsonb_build_object('note', left(trim(p_entry ->> 'note'), 500)); end if;

  elsif p_kind = 'exNotes' then
    -- prywatna notatka do ćwiczenia: klucz = znormalizowana nazwa (id), pusty tekst = usunięta
    if keyval !~ '^[a-z0-9 ]+$' then raise exception 'Zły klucz notatki'; end if;
    e := jsonb_build_object('id', keyval, 'name', left(coalesce(p_entry ->> 'name', keyval), 120),
                            'text', left(trim(coalesce(p_entry ->> 'text', '')), 300), 'at', to_jsonb(now()));

  else -- dayLog: jeden wpis na dzień
    if coalesce(keyval, '') !~ '^\d{4}-\d{2}-\d{2}$' or keyval::date > current_date + 1 then raise exception 'Zła data'; end if;
    e := jsonb_build_object('date', keyval);
    foreach k in array array['protein', 'kcal', 'steps', 'water', 'fat', 'carbs'] loop
      if p_entry ? k and jsonb_typeof(p_entry -> k) <> 'null' then
        if jsonb_typeof(p_entry -> k) <> 'number' then raise exception 'Zła wartość: %', k; end if;
        v := (p_entry ->> k)::numeric;
        hi := case k when 'protein' then 600 when 'kcal' then 10000 when 'steps' then 100000 when 'fat' then 600 when 'carbs' then 1500 else 15 end;
        if v < 0 or v > hi then raise exception 'Zła wartość: %', k; end if;
        e := e || jsonb_build_object(k, v);
      end if;
    end loop;
    -- zrzut ekranu z aplikacji do liczenia kalorii (np. Fitatu): tylko plik z folderu tego podopiecznego albo z pamięci przeglądarki
    if coalesce(p_entry ->> 'shot', '') <> '' then
      if length(p_entry ->> 'shot') > 300
         or not ((p_entry ->> 'shot') like 'sb:' || p_client_id || '/%' or (p_entry ->> 'shot') like 'idb:%')
         or (p_entry ->> 'shot') like '%..%' then raise exception 'Zły plik zrzutu'; end if;
      e := e || jsonb_build_object('shot', p_entry ->> 'shot');
    end if;
  end if;

  update clients
  set data = jsonb_set(data, array[p_kind],
        coalesce((select jsonb_agg(x order by ord) from (
          select x, ord from jsonb_array_elements(case when jsonb_typeof(data -> p_kind) = 'array' then data -> p_kind else '[]'::jsonb end)
            with ordinality t(x, ord)
          where x ->> key is distinct from keyval
          order by ord desc limit 399) s), '[]'::jsonb)
        || jsonb_build_array(e)),
      updated_at = now()
  where id = p_client_id;
end $$;
revoke all on function public.save_client_entry(text, text, jsonb) from public, anon;
grant execute on function public.save_client_entry(text, text, jsonb) to authenticated;

create or replace function public.guard_client_owned() returns trigger
language plpgsql set search_path = public, extensions as $$
begin
  if coalesce(current_setting('fitowa.rpc', true), '') = '1' then return new; end if;
  new.data := new.data || jsonb_build_object(
    'habitLog', coalesce(old.data -> 'habitLog', '[]'::jsonb),
    'checkins', coalesce(old.data -> 'checkins', '[]'::jsonb),
    -- wiadomości podopiecznego: trener oznacza „przeczytane”, ukrywa i reaguje (react); treści nie zmienia.
    -- Reakcja idzie z zapisu trenera (jej brak = zdjęta), o ile ma on tę wiadomość u siebie.
    'inbox', coalesce((
      select jsonb_agg(case when n is null then o
                            else (o - 'react')
                                 || case when (n ->> 'read') = 'true' then '{"read": true}'::jsonb else '{}'::jsonb end
                                 || case when (n ->> 'hidden') = 'true' then '{"hidden": true}'::jsonb else '{}'::jsonb end
                                 || case when coalesce(n ->> 'react', '') <> '' then jsonb_build_object('react', left(n ->> 'react', 16)) else '{}'::jsonb end end order by ord)
      from jsonb_array_elements(case when jsonb_typeof(old.data -> 'inbox') = 'array' then old.data -> 'inbox' else '[]'::jsonb end)
             with ordinality t(o, ord)
      left join lateral (select n from jsonb_array_elements(case when jsonb_typeof(new.data -> 'inbox') = 'array' then new.data -> 'inbox' else '[]'::jsonb end) n
                         where n ->> 'id' = o ->> 'id' limit 1) m on true), '[]'::jsonb),
    'selfMeasurements', coalesce((
      select jsonb_agg(o
        || case when exists (select 1 from jsonb_array_elements(coalesce(new.data -> 'selfMeasurements', '[]'::jsonb)) n
                             where n ->> 'id' = o ->> 'id' and (n ->> 'hidden')::boolean is true) then '{"hidden": true}'::jsonb else '{}'::jsonb end)
      from jsonb_array_elements(coalesce(old.data -> 'selfMeasurements', '[]'::jsonb)) o), '[]'::jsonb),
    -- raporty: treść od podopiecznego; „przeczytane” i komentarz — z zapisu trenera (gdy ma ten raport u siebie)
    'weeklyReports', coalesce((
      select jsonb_agg(case when n is null then o
                            else (o - 'seenAt' - 'coachNote') || jsonb_strip_nulls(jsonb_build_object(
                                   'seenAt', left(n ->> 'seenAt', 40), 'coachNote', left(n ->> 'coachNote', 2000))) end order by ord)
      from jsonb_array_elements(case when jsonb_typeof(old.data -> 'weeklyReports') = 'array' then old.data -> 'weeklyReports' else '[]'::jsonb end)
             with ordinality t(o, ord)
      left join lateral (select n from jsonb_array_elements(case when jsonb_typeof(new.data -> 'weeklyReports') = 'array' then new.data -> 'weeklyReports' else '[]'::jsonb end) n
                         where n ->> 'id' = o ->> 'id' limit 1) m on true), '[]'::jsonb),
    -- zdjęcia: trener może tylko ukryć / odkryć
    'progressPhotos', coalesce((
      select jsonb_agg(case when n is null then o
                            else (o - 'hidden') || case when (n ->> 'hidden') = 'true' then '{"hidden": true}'::jsonb else '{}'::jsonb end end order by ord)
      from jsonb_array_elements(case when jsonb_typeof(old.data -> 'progressPhotos') = 'array' then old.data -> 'progressPhotos' else '[]'::jsonb end)
             with ordinality t(o, ord)
      left join lateral (select n from jsonb_array_elements(case when jsonb_typeof(new.data -> 'progressPhotos') = 'array' then new.data -> 'progressPhotos' else '[]'::jsonb end) n
                         where n ->> 'id' = o ->> 'id' limit 1) m on true), '[]'::jsonb),
    'dayLog', coalesce(old.data -> 'dayLog', '[]'::jsonb));
  return new;
end $$;

create or replace function public.guard_client_session() returns trigger
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if is_trainer() then
    -- „Jak rano po treningu?” wpisuje podopieczny: zapis trenera ze starszej kopii (ocena, komentarz) tego nie kasuje
    if tg_op = 'UPDATE' and old.data ? 'painNext' and not (new.data ? 'painNext') then
      new.data := new.data || jsonb_build_object('painNext', old.data -> 'painNext');
    end if;
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.data := (new.data - 'clubRate' - 'paymentId' - 'reviewedAt' - 'coachNote' - 'coachReact' - 'withIds') || jsonb_build_object('charge', 'brak');
  else
    foreach k in array array['charge', 'date', 'locationId', 'clubRate', 'paymentId', 'clientId', 'id', 'reviewedAt', 'coachNote', 'coachReact', 'withIds'] loop
      if old.data ? k then
        new.data := jsonb_set(new.data, array[k], old.data -> k);
      else
        new.data := new.data - k;
      end if;
    end loop;
    -- komentarze trenera przy seriach (coachNote, note): zostają z bazy, gdy to samo ćwiczenie ma tyle samo serii
    if jsonb_typeof(new.data -> 'exercises') = 'array' and jsonb_typeof(old.data -> 'exercises') = 'array' then
      new.data := jsonb_set(new.data, '{exercises}', coalesce((
        select jsonb_agg(case
                 when jsonb_typeof(x) = 'object' and jsonb_typeof(x -> 'setsLog') = 'array'
                      and x ->> 'name' = old.data -> 'exercises' -> (i::int - 1) ->> 'name'
                      and jsonb_typeof(old.data -> 'exercises' -> (i::int - 1) -> 'setsLog') = 'array'
                      and jsonb_array_length(x -> 'setsLog') = jsonb_array_length(old.data -> 'exercises' -> (i::int - 1) -> 'setsLog')
                 then jsonb_set(x, '{setsLog}', coalesce((
                        select jsonb_agg(case when jsonb_typeof(s) = 'object'
                                              then (s - 'coachNote') || jsonb_strip_nulls(jsonb_build_object('coachNote', p -> 'coachNote', 'note', coalesce(p -> 'note', s -> 'note')))
                                              else s end order by j)
                        from jsonb_array_elements(x -> 'setsLog') with ordinality u(s, j)
                        cross join lateral (select old.data -> 'exercises' -> (i::int - 1) -> 'setsLog' -> (j::int - 1) as p) q), '[]'::jsonb))
                 else x end order by i)
        from jsonb_array_elements(new.data -> 'exercises') with ordinality t(x, i)), '[]'::jsonb));
    end if;
    new.id := old.id;
    new.client_id := old.client_id;
  end if;
  return new;
end $$;

create or replace function public.push_on_sessions() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record; trainer boolean := is_trainer();
begin
  if (select count(*) from new_rows) > 20 then return null; end if;
  for r in
    select n.client_id, n.data nd, null::jsonb od from new_rows n where tg_op = 'INSERT'
  loop
    if not trainer and jsonb_typeof(r.nd -> 'pain') = 'number' and (r.nd ->> 'pain')::numeric >= 5 then
      perform push_send('trainer', r.client_id, 'Ból ' || (r.nd ->> 'pain') || '/10 — ' || push_first_name(r.client_id),
        coalesce(r.nd ->> 'workoutName', 'Trening') || ' · ' || push_dm(r.nd ->> 'date'), '/app/?c=' || r.client_id || '&t=Treningi', 'pain-' || r.client_id);
    end if;
  end loop;
  if tg_op = 'UPDATE' then
    for r in select n.client_id, n.data nd, o.data od from new_rows n join old_rows o on o.id = n.id loop
      if not trainer and jsonb_typeof(r.nd -> 'pain') = 'number' and (r.nd ->> 'pain')::numeric >= 5
         and coalesce((case when jsonb_typeof(r.od -> 'pain') = 'number' then (r.od ->> 'pain')::numeric end), 0) < 5 then
        perform push_send('trainer', r.client_id, 'Ból ' || (r.nd ->> 'pain') || '/10 — ' || push_first_name(r.client_id),
          coalesce(r.nd ->> 'workoutName', 'Trening') || ' · ' || push_dm(r.nd ->> 'date'), '/app/?c=' || r.client_id || '&t=Treningi', 'pain-' || r.client_id);
      end if;
      if trainer and length(trim(coalesce(r.nd ->> 'coachNote', ''))) > 0 and (r.nd ->> 'coachNote') is distinct from (r.od ->> 'coachNote') then
        perform push_send('client', r.client_id, 'Trener skomentował trening', r.nd ->> 'coachNote', '/app/', 'note-' || (r.nd ->> 'id'));
      -- sama reakcja (bez nowego komentarza): krótkie powiadomienie
      elsif trainer and coalesce(r.nd ->> 'coachReact', '') <> '' and (r.nd ->> 'coachReact') is distinct from (r.od ->> 'coachReact') then
        perform push_send('client', r.client_id, 'Trener zareagował ' || left(r.nd ->> 'coachReact', 16), coalesce(r.nd ->> 'workoutName', 'Trening') || ' · ' || push_dm(r.nd ->> 'date'), '/app/', 'react-' || (r.nd ->> 'id'));
      end if;
    end loop;
  end if;
  return null;
exception when others then
  raise warning 'push_on_sessions: %', sqlerrm;
  return null;
end $$;
revoke execute on function public.push_on_sessions() from public, anon, authenticated;

notify pgrst, 'reload schema';

-- ------------------------------------------------------------------------------------------------------------
-- 70. (styczeń 2027) „Źle się czuję”: znacznik przerwanego treningu (sessions.data.stopped) to informacja o zdrowiu,
--     więc współpracownik bez podglądu zdrowia go nie dostaje.
--     Podmienia staff_snapshot (ostatnia definicja: sekcja 49); jedyna zmiana to usunięcie pola „stopped” z treningów.
--     Ta sama reguła jest w lib/staffPerms.ts (staffDbView). Uprawnień nie zmienia. Można uruchomić wiele razy.
-- ------------------------------------------------------------------------------------------------------------
create or replace function public.staff_snapshot() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me staff := staff_me();
  vis text[];
  money boolean;
begin
  if me.id is null then raise exception 'Brak dostępu' using errcode = '42501'; end if;
  select coalesce(array_agg(c.id), '{}') into vis from clients c
  where me.role = 'asystent'
     or exists (select 1 from staff_client_access a where a.staff_id = me.id and a.client_id = c.id and a.status = 'zgoda' and cardinality(a.areas) > 0);
  money := has_staff_perm('payments', 'view', null);
  return jsonb_build_object(
    'me', jsonb_build_object('id', me.id, 'email', me.email, 'name', me.name, 'role', me.role, 'specialty', me.specialty,
                             'perms', me.perms, 'status', me.status, 'createdAt', me.created_at),
    'clients', coalesce((select jsonb_agg(staff_client_view(c.data, c.id) order by c.id) from clients c where c.id = any (vis)), '[]'::jsonb),
    'plans', coalesce((select jsonb_agg(p.data order by p.id) from plans p
                       where case when me.role = 'asystent' then has_staff_perm('plans', 'view', null)
                                  else p.client_id = any (vis) and has_staff_perm('plans', 'view', p.client_id) end), '[]'::jsonb),
    'sessions', coalesce((select jsonb_agg((case when has_staff_perm('payments', 'view', s.client_id) then s.data
                                                 else s.data - 'clubRate' - 'paymentId' end)
                                          - (case when has_staff_perm('health', 'view', s.client_id) then '{}'::text[] else array['stopped'] end) order by s.id)
                          from sessions s where s.client_id = any (vis)
                            and (has_staff_perm('plans', 'view', s.client_id) or has_staff_perm('calendar', 'view', s.client_id))), '[]'::jsonb),
    'appointments', coalesce((select jsonb_agg(x.data order by x.id) from appointments x
                              where x.client_id = any (vis) and has_staff_perm('calendar', 'view', x.client_id)), '[]'::jsonb),
    'library', case when has_staff_perm('plans', 'view', null) then coalesce((select jsonb_agg(l.data order by l.id) from library l), '[]'::jsonb) else '[]'::jsonb end,
    'locations', coalesce((select jsonb_agg(case when money then l.data else (l.data - 'clubRate') || '{"payouts": []}'::jsonb end order by l.id) from locations l), '[]'::jsonb),
    'trainer_notes', coalesce((select jsonb_agg(jsonb_pick(n.data, staff_fields('notes_' || me.role)) order by n.id) from trainer_notes n
                               where n.client_id = any (vis) and has_staff_perm('health', 'view', n.client_id)), '[]'::jsonb),
    'access', coalesce((select jsonb_agg(jsonb_build_object('staffId', a.staff_id, 'clientId', a.client_id, 'areas', to_jsonb(a.areas),
                                                            'status', a.status, 'requestedAt', a.requested_at, 'decidedAt', a.decided_at))
                        from staff_client_access a where a.staff_id = me.id), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'staffId', n.staff_id, 'author', n.author, 'clientId', n.client_id,
                                                           'text', n.text, 'at', n.created_at) order by n.created_at desc)
                       from (select * from staff_notes where staff_id = me.id order by created_at desc limit 300) n), '[]'::jsonb));
end $$;

notify pgrst, 'reload schema';

-- ------------------------------------------------------------------------------------------------
-- 73. Filmy trenera do ćwiczeń („Trening gotowy bez internetu”). Można uruchomić ponownie.
-- ------------------------------------------------------------------------------------------------
--     Trener wgrywa własny film w oknie ćwiczenia; plik trafia do koszyka „set-videos” (sekcja 12), do folderu
--     „biblioteka”. Folder nie należy do żadnego podopiecznego, więc dotychczasowe reguły go nie obejmują:
--     tu dochodzi sam ODCZYT dla podopiecznych z powiązanym kontem i dla zespołu. Wgrywa i kasuje tylko trener
--     (reguła set_videos_trainer). Nagrania podopiecznych zostają tak prywatne jak dotąd.
drop policy if exists set_videos_library_read on storage.objects;
create policy set_videos_library_read on storage.objects for select to authenticated
  using (
    bucket_id = 'set-videos'
    and (storage.foldername(name))[1] = 'biblioteka'
    and (exists (select 1 from public.my_client_ids()) or (select public.is_staff()))
  );

notify pgrst, 'reload schema';

-- ------------------------------------------------------------------------------------------------------------
-- 72. Rozmowa i powiadomienia (runda 7, zespół C). Można uruchomić ponownie. Wymaga sekcji 15, 20, 21, 25, 29, 33, 42 i 47.
--     180 „Wyślij jutro rano”: tabela scheduled_messages (czyta tylko trener; w clients.data nic nie ma, więc
--         podopieczny nie widzi jej żadną drogą). Wysyła baza (zadanie fitowa-push-minute co 5 minut), także przy
--         zamkniętej aplikacji. Jedna transakcja: wiadomość w rozmowie, usunięcie z kolejki i powiadomienie.
--     181 „Popraw wysłaną”: edit_message, 15 minut od godziny zapisu W BAZIE, tylko własna; wcześniejsza treść w prev.
--     183 „Do omówienia”: clients.data.talk tylko przez talk_save. Prywatne punkty trenera są w trainer_notes.
--     185, 186: push_prefs (cisza nocna i kategorie, na konto) i push_held (wstrzymane). Decyduje push_send.
--     194 „Plan na gorszy dzień”: clients.data.badDay przez save_bad_day; powiadomienie raz dziennie i tylko, gdy
--         trening z planu na dziś nadal czeka.
--     Podmienione funkcje: push_send (sekcja 20), auto_message_deliver (sekcja 29), push_on_clients (sekcja 47).
--     Wyłączenie zadania: select cron.unschedule('fitowa-push-minute');
-- ------------------------------------------------------------------------------------------------------------

-- Zegar powiadomień. Osobna funkcja tylko po to, żeby testy mogły ustawić inną godzinę.
create or replace function public.push_now() returns timestamptz language sql stable set search_path = public as $$ select now() $$;
revoke all on function public.push_now() from public, anon, authenticated;

-- a) Cisza nocna i wybór powiadomień
create table if not exists public.push_prefs (
  user_id uuid primary key references auth.users on delete cascade,
  quiet boolean not null default false,
  q_from smallint not null default 1290 check (q_from between 0 and 1439), -- minuta doby, czas polski (21:30)
  q_to smallint not null default 390 check (q_to between 0 and 1439),      -- 6:30
  urgent boolean not null default true,
  off text[] not null default '{}',
  visits text not null default 'all' check (visits in ('all', 'cancel', 'off')),
  updated_at timestamptz not null default now()
);
alter table public.push_prefs enable row level security;
revoke all on public.push_prefs from anon, authenticated;

create table if not exists public.push_held (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  role text not null,
  client_id text,
  title text not null,
  body text not null default '',
  url text not null default '/app/',
  tag text,
  at timestamptz not null default now()
);
create index if not exists push_held_user_idx on public.push_held (user_id, id);
alter table public.push_held enable row level security;
revoke all on public.push_held from anon, authenticated;

create or replace function public.push_prefs_json(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_build_object('quiet', quiet, 'from', q_from, 'to', q_to, 'urgent', urgent, 'off', to_jsonb(off), 'visits', visits)
                   from push_prefs where user_id = p_user),
                  '{"quiet": false, "from": 1290, "to": 390, "urgent": true, "off": [], "visits": "all"}'::jsonb);
$$;
revoke all on function public.push_prefs_json(uuid) from public, anon, authenticated;

create or replace function public.my_push_prefs() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Brak dostępu'; end if;
  return push_prefs_json(auth.uid());
end $$;
revoke all on function public.my_push_prefs() from public, anon;
grant execute on function public.my_push_prefs() to authenticated;

create or replace function public.save_push_prefs(p_prefs jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare f int; t int; o text[];
begin
  if auth.uid() is null or not (is_trainer() or exists (select 1 from my_client_ids())) then raise exception 'Brak dostępu'; end if;
  if jsonb_typeof(p_prefs) is distinct from 'object' or jsonb_typeof(p_prefs -> 'quiet') is distinct from 'boolean' or jsonb_typeof(p_prefs -> 'urgent') is distinct from 'boolean'
     or jsonb_typeof(p_prefs -> 'from') is distinct from 'number' or jsonb_typeof(p_prefs -> 'to') is distinct from 'number'
     or jsonb_typeof(p_prefs -> 'off') is distinct from 'array' or coalesce(p_prefs ->> 'visits', '') not in ('all', 'cancel', 'off') then
    raise exception 'Złe ustawienia powiadomień';
  end if;
  f := (p_prefs ->> 'from')::numeric::int; t := (p_prefs ->> 'to')::numeric::int;
  if f not between 0 and 1439 or t not between 0 and 1439 or f = t then raise exception 'Zła godzina'; end if;
  select coalesce(array_agg(distinct x), '{}') into o from jsonb_array_elements_text(p_prefs -> 'off') x
  where x in ('messages', 'training', 'habits', 'payments', 'reports', 'leads');
  insert into push_prefs (user_id, quiet, q_from, q_to, urgent, off, visits, updated_at)
  values (auth.uid(), (p_prefs ->> 'quiet')::boolean, f, t, (p_prefs ->> 'urgent')::boolean, o, p_prefs ->> 'visits', now())
  on conflict (user_id) do update set quiet = excluded.quiet, q_from = excluded.q_from, q_to = excluded.q_to,
    urgent = excluded.urgent, off = excluded.off, visits = excluded.visits, updated_at = now();
  return push_prefs_json(auth.uid());
end $$;
revoke all on function public.save_push_prefs(jsonb) from public, anon;
grant execute on function public.save_push_prefs(jsonb) to authenticated;

-- Rodzaj powiadomienia po znaczniku (tag). Nieznany znacznik = null: zawsze przychodzi.
create or replace function public.push_category(p_tag text, p_title text) returns text
language sql immutable set search_path = public as $$
  select case
    when p_tag like 'urgent-%' or p_tag like 'pain-%' then 'urgent'
    when p_tag = 'reply' or p_tag like 'note-%' or p_tag like 'react-%' or p_tag like 'inbox-%' then 'messages'
    when p_tag in ('appt', 'visit') or p_tag like 'appt-reply-%' or (p_tag = 'daily' and p_title = 'Masz dziś wizytę') then 'visits'
    when p_tag in ('daily', 'workout', 'week') or p_tag like 'workout-%' or p_tag like 'move-%' or p_tag like 'skip-%' then 'training'
    when p_tag = 'checkin' then 'habits'
    when p_tag = 'pay' then 'payments'
    when p_tag like 'report-%' or p_tag like 'intake-%' then 'reports'
    when p_tag like 'trial-%' then 'leads' end;
$$;
revoke all on function public.push_category(text, text) from public, anon, authenticated;

create or replace function public.push_is_cancel(p_title text) returns boolean
language sql immutable set search_path = public as $$ select coalesce(p_title, '') ~ '^(Wizyta odwołana|Odwołanie|Późne odwołanie)' $$;
revoke all on function public.push_is_cancel(text) from public, anon, authenticated;

-- Czy ta osoba chce to powiadomienie. Przy „Zostaw tylko odwołania” przechodzi też zmiana terminu (jedna i druga
-- znaczy: nie jedź o starej godzinie). Ból i pilne wiadomości: zawsze.
create or replace function public.push_wanted(p_prefs jsonb, p_tag text, p_title text, p_body text) returns boolean
language plpgsql immutable set search_path = public as $$
declare cat text := push_category(p_tag, p_title); v text := p_prefs ->> 'visits';
begin
  if cat is null or cat = 'urgent' then return true; end if;
  if cat = 'visits' then
    return v = 'all' or (v = 'cancel' and (push_is_cancel(p_title) or p_title like 'Zmiana terminu%'));
  end if;
  -- „Masz dziś trening / Wizyta o 17:00” należy też do wizyt
  if p_tag = 'daily' and p_body like 'Wizyta o %' and v = 'all' then return true; end if;
  return not (p_prefs -> 'off') ? cat;
end $$;
revoke all on function public.push_wanted(jsonb, text, text, text) from public, anon, authenticated;

-- Czy teraz trwa cisza. Liczy się godzina na zegarze w Polsce, więc zmiana czasu niczego nie przesuwa.
create or replace function public.push_quiet_at(p_prefs jsonb, p_at timestamptz) returns boolean
language sql stable set search_path = public as $$
  select coalesce((p_prefs ->> 'quiet')::boolean, false) and case
    when (p_prefs ->> 'from')::int < (p_prefs ->> 'to')::int then m >= (p_prefs ->> 'from')::int and m < (p_prefs ->> 'to')::int
    else m >= (p_prefs ->> 'from')::int or m < (p_prefs ->> 'to')::int end
  from (select (extract(hour from l) * 60 + extract(minute from l))::int m from (select p_at at time zone 'Europe/Warsaw' l) a) b;
$$;
revoke all on function public.push_quiet_at(jsonb, timestamptz) from public, anon, authenticated;

-- Sam wydruk do funkcji Edge (bez żadnych decyzji).
create or replace function public.push_post(p_subs jsonb, p_title text, p_body text, p_url text, p_tag text) returns void
language plpgsql security definer set search_path = public as $$
declare cfg_url text; cfg_secret text;
begin
  select value into cfg_url from push_config where key = 'url';
  select value into cfg_secret from push_config where key = 'secret';
  if p_subs is null or coalesce(cfg_url, '') = '' or coalesce(cfg_secret, '') = '' then return; end if;
  perform net.http_post(
    url := cfg_url,
    body := jsonb_build_object('subscriptions', p_subs, 'title', left(p_title, 80), 'body', left(coalesce(p_body, ''), 180),
                               'url', coalesce(p_url, '/app/'), 'tag', p_tag),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', cfg_secret),
    timeout_milliseconds := 8000);
end $$;
revoke all on function public.push_post(jsonb, text, text, text, text) from public, anon, authenticated;

-- push_send: treść z sekcji 20 + wybór osoby (push_prefs) i cisza nocna (push_held). Bez wiersza w push_prefs działa jak dotąd.
create or replace function public.push_send(p_role text, p_client_id text, p_title text, p_body text, p_url text, p_tag text, p_once text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare subs jsonb; cfg_url text; cfg_secret text; u record; pr jsonb; now_subs jsonb := '[]'::jsonb;
begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'net' and p.proname = 'http_post') then
    return; -- pg_net nie jest włączone — bez powiadomień
  end if;
  select value into cfg_url from push_config where key = 'url';
  select value into cfg_secret from push_config where key = 'secret';
  if coalesce(cfg_url, '') = '' or coalesce(cfg_secret, '') = '' then return; end if;
  select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'keys', s.keys)) into subs
  from push_subscriptions s
  where (p_role = 'trainer' and s.role = 'trainer' and s.user_id in (select user_id from trainers))
     or (p_role = 'client' and s.role = 'client' and s.client_id = p_client_id);
  if subs is null then return; end if;
  if p_once is not null then
    delete from push_log where at < now() - interval '1 day';
    if exists (select 1 from push_log where key = p_role || ':' || coalesce(p_client_id, '') || ':' || p_once and at > now() - interval '3 minutes') then return; end if;
    insert into push_log (key, at) values (p_role || ':' || coalesce(p_client_id, '') || ':' || p_once, now())
    on conflict (key) do update set at = excluded.at;
  end if;
  -- sekcja 72: każda osoba ma własne ustawienia
  for u in
    select s.user_id, jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'keys', s.keys)) us
    from push_subscriptions s
    where (p_role = 'trainer' and s.role = 'trainer' and s.user_id in (select user_id from trainers))
       or (p_role = 'client' and s.role = 'client' and s.client_id = p_client_id)
    group by s.user_id
  loop
    pr := push_prefs_json(u.user_id);
    continue when not push_wanted(pr, p_tag, p_title, coalesce(p_body, ''));
    if push_quiet_at(pr, push_now())
       and not ((pr ->> 'urgent')::boolean and (push_category(p_tag, p_title) = 'urgent' or push_is_cancel(p_title))) then
      insert into push_held (user_id, role, client_id, title, body, url, tag, at)
      values (u.user_id, p_role, p_client_id, left(p_title, 80), left(coalesce(p_body, ''), 180), coalesce(p_url, '/app/'), p_tag, push_now());
      continue;
    end if;
    now_subs := now_subs || u.us;
  end loop;
  if jsonb_array_length(now_subs) = 0 then return; end if;
  perform push_post(now_subs, p_title, p_body, p_url, p_tag);
exception when others then
  raise warning 'push_send: %', sqlerrm; -- powiadomienie nigdy nie psuje zapisu
end $$;
revoke all on function public.push_send from public, anon, authenticated;

-- Linia zbiorczego powiadomienia: „Raport tygodniowy: Zofia” → „Zofia: raport tygodniowy, 22:30”.
create or replace function public.push_held_line(p_title text, p_n int, p_at timestamptz) returns text
language sql stable set search_path = public as $$
  select left(case when t ~ '^(Wiadomość|Pilne|Ankieta|Raport tygodniowy|Odwołanie|Późne odwołanie|Potwierdzenie|Przeniesiony trening|Odpuszczony trening|Jednak zrobi trening|Chce dołączyć|Tydzień próbny): .'
              then split_part(t, ': ', 2) || ': ' || lower(left(t, 1)) || substr(split_part(t, ': ', 1), 2)
              else t end, 52)
         || case when p_n > 1 then ' (' || p_n || ')' else '' end
         || ', ' || to_char(p_at at time zone 'Europe/Warsaw', 'FMHH24:MI')
  from (select regexp_replace(p_title, ' — ', ', ') t) x;
$$;
revoke all on function public.push_held_line(text, int, timestamptz) from public, anon, authenticated;

-- Koniec ciszy: wszystko, co czekało, przychodzi jako JEDNO powiadomienie. Zwraca liczbę osób.
create or replace function public.push_release() returns int
language plpgsql security definer set search_path = public as $$
declare
  u record; pr jsonb; subs jsonb; h push_held; g record; kept push_held[]; m text; seen timestamp; due timestamp;
  nowl timestamp := push_now() at time zone 'Europe/Warsaw'; cnt int; lines text; k int; n int := 0;
begin
  for u in select distinct user_id, role from push_held loop
    begin
      pr := push_prefs_json(u.user_id);
      continue when push_quiet_at(pr, push_now());
      kept := '{}';
      -- usunięcie i wysyłka w jednej transakcji: drugi przebieg nic tu już nie znajdzie
      for h in with d as (delete from push_held where user_id = u.user_id and role = u.role returning *) select * from d order by id loop
        seen := h.at at time zone 'Europe/Warsaw';
        continue when seen < nowl - interval '3 days';
        continue when not push_wanted(pr, h.tag, h.title, h.body);
        if h.tag = 'visit' then
          if h.title like 'Niedługo%' then
            m := substring(h.body from ' o (\d{1,2}:\d{2})');
            if m is not null then
              due := seen::date + m::time;
              if due < seen then due := due + interval '1 day'; end if;
              continue when due <= nowl; -- wizyta już była
            end if;
            h.body := regexp_replace(h.body, '\.? Za [^.]*\.$', '.');
          elsif nowl::date > seen::date then
            h.title := replace(h.title, 'Jutro', 'Dziś');
            h.body := regexp_replace(h.body, '^Jutro', 'Dziś');
          end if;
        elsif h.tag in ('daily', 'checkin') and nowl::date > seen::date then
          continue; -- przypomnienie na wczoraj
        end if;
        kept := kept || h;
      end loop;
      select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'keys', s.keys)) into subs
      from push_subscriptions s
      where s.user_id = u.user_id and s.role = u.role and (u.role <> 'trainer' or s.user_id in (select user_id from trainers));
      continue when subs is null or coalesce(array_length(kept, 1), 0) = 0;
      select count(*) into cnt from (select 1 from unnest(kept) x group by x.tag, x.title) c;
      if cnt = 1 then
        h := kept[array_length(kept, 1)];
        perform push_post(subs, h.title, h.body, h.url, h.tag);
      else
        lines := ''; k := 0;
        for g in select x.title, count(*)::int c, max(x.at) at, min(x.id) o from unnest(kept) x group by x.tag, x.title
                 order by (push_category(x.tag, x.title) = 'urgent') desc nulls last, min(x.id) loop
          exit when k >= 4 or length(lines) + length(push_held_line(g.title, g.c, g.at)) > 150;
          lines := lines || case when k > 0 then E'\n' else '' end || push_held_line(g.title, g.c, g.at);
          k := k + 1;
        end loop;
        if k < cnt then lines := lines || E'\ni jeszcze ' || (cnt - k); end if;
        perform push_post(subs,
          case when (pr ->> 'from')::int > (pr ->> 'to')::int then 'Przez noc czekały ' else 'W czasie ciszy czekały ' end || cnt
            || case when cnt % 10 between 2 and 4 and cnt % 100 not between 12 and 14 then ' sprawy' else ' spraw' end,
          lines, '/app/', 'held');
      end if;
      n := n + 1;
    exception when others then
      raise warning 'push_release (%): %', u.user_id, sqlerrm;
    end;
  end loop;
  return n;
end $$;
revoke all on function public.push_release() from public, anon, authenticated;

-- „Wyślij próbne”: na to urządzenie, z pominięciem ciszy i wyboru; najwyżej raz na 15 sekund.
create or replace function public.push_test(p_endpoint text) returns boolean
language plpgsql security definer set search_path = public as $$
declare subs jsonb; k text := 'test:' || auth.uid();
begin
  if auth.uid() is null then raise exception 'Brak dostępu'; end if;
  select jsonb_agg(jsonb_build_object('endpoint', endpoint, 'keys', keys)) into subs
  from push_subscriptions where user_id = auth.uid() and endpoint = p_endpoint;
  if subs is null then return false; end if;
  if exists (select 1 from push_log where key = k and at > now() - interval '15 seconds') then raise exception 'Poczekaj chwilę przed kolejnym próbnym.'; end if;
  insert into push_log (key, at) values (k, now()) on conflict (key) do update set at = excluded.at;
  perform push_post(subs, 'Działa.', 'Tak wygląda powiadomienie na tym telefonie.', '/app/', 'test');
  return true;
end $$;
revoke all on function public.push_test(text) from public, anon;
grant execute on function public.push_test(text) to authenticated;

-- auto_message_deliver: treść z sekcji 29; zmiana: wiadomości o pakiecie mają znacznik „pay” (kategoria Płatności).
create or replace function public.auto_message_deliver(p_client_id text, p_kind text, p_key text, p_text text) returns boolean
language plpgsql security definer set search_path = public as $$
declare lid bigint; rid text := 'auto-' || p_kind || '-' || substr(md5(p_client_id || '|' || p_kind || '|' || p_key), 1, 12);
begin
  if length(trim(coalesce(p_text, ''))) = 0 then return false; end if;
  -- sekcja 29: w czasie urlopu trenera automatyczne wiadomości nie wychodzą
  if trainer_vacation_text() is not null then return false; end if;
  insert into auto_message_log (client_id, kind, key, text, reply_id) values (p_client_id, p_kind, p_key, left(p_text, 2000), rid)
  on conflict (client_id, kind, key) do nothing returning id into lid;
  if lid is null then return false; end if;
  perform set_config('fitowa.rpc', '1', true); -- zapis z bazy: strażnicy profilu przepuszczają
  update clients
  set data = jsonb_set(data, '{replies}',
        coalesce((select jsonb_agg(x order by ord) from (
          select x, ord from jsonb_array_elements(case when jsonb_typeof(data -> 'replies') = 'array' then data -> 'replies' else '[]'::jsonb end)
            with ordinality t(x, ord) order by ord desc limit 199) s), '[]'::jsonb)
        || jsonb_build_array(jsonb_build_object('id', rid, 'at', to_jsonb(now()), 'text', left(p_text, 2000), 'auto', p_kind)))
        -- znacznik wersji: zapis profilu z nieaktualnej kopii (aplikacja otwarta przed wysyłką) nie skasuje wiadomości
        || jsonb_build_object('autoMsgRev', rid),
      updated_at = now()
  where id = p_client_id;
  -- trener uruchamia ręcznie → push wysyła wyzwalacz push_clients (sekcja 20); z harmonogramu — tutaj
  if not is_trainer() then
    perform push_send('client', p_client_id, 'Wiadomość od trenera', p_text, '/app/', case when p_kind in ('package', 'pkgExpiry') then 'pay' else 'reply' end);
  end if;
  return true;
end $$;
revoke all on function public.auto_message_deliver from public, anon, authenticated;

-- push_on_clients: treść z sekcji 47; zmiana: znacznik „pay” dla wiadomości o pakiecie.
create or replace function public.push_on_clients() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record; x jsonb; trainer boolean := is_trainer();
begin
  if (select count(*) from new_rows) > 20 then return null; end if; -- import / przywracanie kopii — bez powiadomień
  for r in select n.id, n.data nd, o.data od from new_rows n join old_rows o on o.id = n.id loop
    if not trainer then
      for x in select e from jsonb_array_elements(case when jsonb_typeof(r.nd -> 'inbox') = 'array' then r.nd -> 'inbox' else '[]'::jsonb end) e
               where not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(r.od -> 'inbox') = 'array' then r.od -> 'inbox' else '[]'::jsonb end) f where f ->> 'id' = e ->> 'id')
      loop
        if (x -> 'urgent') = 'true'::jsonb then -- sekcja 47
          perform push_send('trainer', r.id, 'Pilne: ' || push_first_name(r.id), x ->> 'text', '/app/?c=' || r.id || '&t=Przegląd', 'urgent-' || r.id);
        else
          perform push_send('trainer', r.id, 'Wiadomość: ' || push_first_name(r.id), x ->> 'text', '/app/?c=' || r.id || '&t=Przegląd', 'inbox-' || r.id);
        end if;
      end loop;
      if r.nd #>> '{intake,updatedAt}' is distinct from r.od #>> '{intake,updatedAt}' and r.nd ? 'intake' then
        perform push_send('trainer', r.id, 'Ankieta: ' || push_first_name(r.id),
          case when r.od ? 'intake' then 'Zaktualizowana ankieta' else 'Nowa ankieta do przejrzenia' end,
          '/app/?c=' || r.id || '&t=Profil', 'intake-' || r.id, 'intake');
      end if;
      for x in select e from jsonb_array_elements(case when jsonb_typeof(r.nd -> 'weeklyReports') = 'array' then r.nd -> 'weeklyReports' else '[]'::jsonb end) e
               where not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(r.od -> 'weeklyReports') = 'array' then r.od -> 'weeklyReports' else '[]'::jsonb end) f where f ->> 'id' = e ->> 'id')
      loop
        perform push_send('trainer', r.id, 'Raport tygodniowy: ' || push_first_name(r.id), coalesce(left(x ->> 'comment', 140), 'Tydzień od ' || push_dm(x ->> 'week')),
          '/app/?c=' || r.id || '&t=Przegląd', 'report-' || r.id);
      end loop;
    else
      for x in select e from jsonb_array_elements(case when jsonb_typeof(r.nd -> 'replies') = 'array' then r.nd -> 'replies' else '[]'::jsonb end) e
               where not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(r.od -> 'replies') = 'array' then r.od -> 'replies' else '[]'::jsonb end) f where f ->> 'id' = e ->> 'id')
      loop
        perform push_send('client', r.id, 'Odpowiedź od trenera', x ->> 'text', '/app/',
          case when x ->> 'auto' in ('package', 'pkgExpiry') then 'pay' else 'reply' end); -- sekcja 72
      end loop;
    end if;
  end loop;
  return null;
exception when others then
  raise warning 'push_on_clients: %', sqlerrm;
  return null;
end $$;
revoke execute on function public.push_on_clients() from public, anon, authenticated;

-- b) Strażnik rozmowy i nowych pól: zapis profilu przez trenera (cały wiersz z jego kopii) nie zmienia treści już
--    wysłanych odpowiedzi, nie kasuje wiadomości wysłanej w tym czasie przez bazę i nie rusza talk ani badDay.
--    Nowa odpowiedź dostaje „sat”: godzinę zapisu w bazie (od niej liczy się 15 minut na poprawkę).
create or replace function public.guard_client_chat72() returns trigger
language plpgsql set search_path = public, extensions as $$
declare k text; oldr jsonb; newr jsonb;
begin
  if coalesce(current_setting('fitowa.rpc', true), '') = '1' then return new; end if;
  foreach k in array array['talk', 'badDay'] loop
    if old.data ? k then new.data := jsonb_set(new.data, array[k], old.data -> k); else new.data := new.data - k; end if;
  end loop;
  if new.data -> 'replies' is not distinct from old.data -> 'replies' then
    if old.data ? 'schedRev' then new.data := jsonb_set(new.data, '{schedRev}', old.data -> 'schedRev'); end if;
    return new;
  end if;
  oldr := case when jsonb_typeof(old.data -> 'replies') = 'array' then old.data -> 'replies' else '[]'::jsonb end;
  newr := case when jsonb_typeof(new.data -> 'replies') = 'array' then new.data -> 'replies' else '[]'::jsonb end;
  if old.data ? 'schedRev' and (new.data ->> 'schedRev') is distinct from (old.data ->> 'schedRev') then
    newr := coalesce((select jsonb_agg(x order by x ->> 'at') from (
      select x from jsonb_array_elements(newr) x
      union all
      select o from jsonb_array_elements(oldr) o
      where o ? 'sched' and not exists (select 1 from jsonb_array_elements(newr) n where n ->> 'id' = o ->> 'id')) t), '[]'::jsonb);
  end if;
  new.data := jsonb_set(new.data, '{replies}', coalesce((
    select jsonb_agg(case
        when jsonb_typeof(n) <> 'object' then n
        when o is not null then (n - 'text' - 'at' - 'sat' - 'prev' - 'editedAt' - 'sched')
             || jsonb_strip_nulls(jsonb_build_object('text', o -> 'text', 'at', o -> 'at', 'sat', o -> 'sat', 'prev', o -> 'prev', 'editedAt', o -> 'editedAt', 'sched', o -> 'sched'))
        else (n - 'prev' - 'editedAt' - 'sched') || jsonb_build_object('sat', now()) end order by ord)
    from jsonb_array_elements(newr) with ordinality t(n, ord)
    left join lateral (select o from jsonb_array_elements(oldr) o where o ->> 'id' = n ->> 'id' limit 1) m on true), '[]'::jsonb));
  if old.data ? 'schedRev' then new.data := jsonb_set(new.data, '{schedRev}', old.data -> 'schedRev'); else new.data := new.data - 'schedRev'; end if;
  return new;
end $$;
revoke execute on function public.guard_client_chat72() from public, anon, authenticated;
drop trigger if exists guard_client_chat72 on public.clients;
create trigger guard_client_chat72 before update on public.clients
  for each row execute function public.guard_client_chat72();

-- Poprawka wysłanej wiadomości. Trener: swoja odpowiedź, podopieczny: swoja wiadomość. 15 minut według zegara bazy.
create or replace function public.edit_message(p_client_id text, p_id text, p_text text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare fld text; d jsonb; m jsonb; txt text := trim(coalesce(p_text, '')); sent timestamptz; i int; pv jsonb; old_txt text;
begin
  if is_trainer() then fld := 'replies';
  elsif p_client_id in (select my_client_ids()) then fld := 'inbox';
  else raise exception 'Brak dostępu'; end if;
  if length(txt) = 0 or length(txt) > 2000 then raise exception 'Zła długość wiadomości'; end if;
  select data into d from clients where id = p_client_id for update;
  select x, ord::int - 1 into m, i
  from jsonb_array_elements(case when jsonb_typeof(d -> fld) = 'array' then d -> fld else '[]'::jsonb end) with ordinality t(x, ord)
  where x ->> 'id' = p_id limit 1;
  if m is null then raise exception 'Nie ma tej wiadomości'; end if;
  if m ? 'auto' or m ? 'group' or m ? 'move' or (m -> 'textAuto') = 'true'::jsonb or (m -> 'hidden') = 'true'::jsonb then raise exception 'Tej wiadomości nie można poprawić'; end if;
  old_txt := coalesce(m ->> 'text', '');
  if old_txt = txt then return m; end if; -- ponowienie z kolejki po zerwanym połączeniu
  begin
    sent := least(coalesce((m ->> 'sat')::timestamptz, (m ->> 'at')::timestamptz), now());
  exception when others then sent := null; end;
  if sent is null or push_now() > sent + interval '15 minutes' then raise exception 'Minęło 15 minut. Tej wiadomości nie można już poprawić.'; end if;
  pv := case when jsonb_typeof(m -> 'prev') = 'array' then m -> 'prev' else '[]'::jsonb end;
  if jsonb_array_length(pv) >= 10 then raise exception 'Ta wiadomość była już poprawiana 10 razy.'; end if;
  pv := pv || jsonb_build_array(jsonb_build_object('text', old_txt, 'at', coalesce(m -> 'editedAt', m -> 'at')));
  m := m || jsonb_build_object('text', txt, 'editedAt', now(), 'prev', pv);
  perform set_config('fitowa.rpc', '1', true);
  update clients set data = jsonb_set(data, array[fld, i::text], m), updated_at = now() where id = p_client_id;
  -- powiadomienie wstrzymane na noc ma iść już z poprawioną treścią
  update push_held set body = left(txt, 180)
  where body = left(old_txt, 180) and client_id = p_client_id
    and ((fld = 'replies' and role = 'client' and tag = 'reply') or (fld = 'inbox' and role = 'trainer' and tag in ('inbox-' || p_client_id, 'urgent-' || p_client_id)));
  return m;
end $$;
revoke all on function public.edit_message(text, text, text) from public, anon;
grant execute on function public.edit_message(text, text, text) to authenticated;

-- c) Zaplanowane wiadomości trenera
create table if not exists public.scheduled_messages (
  id uuid primary key,
  client_id text not null,
  text text not null check (length(text) between 1 and 2000),
  reply_to jsonb,
  due_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists scheduled_messages_due_idx on public.scheduled_messages (due_at);
alter table public.scheduled_messages enable row level security;
drop policy if exists trainer_read on public.scheduled_messages;
create policy trainer_read on public.scheduled_messages for select to authenticated using (public.is_trainer());
revoke all on public.scheduled_messages from anon, authenticated;
grant select on public.scheduled_messages to authenticated;

-- p_new = false: zmiana już zaplanowanej (gdy zdążyła wyjść, zwraca null i nic nie tworzy).
create or replace function public.schedule_message(p_id uuid, p_client_id text, p_text text, p_due timestamptz, p_reply_to jsonb default null, p_new boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare txt text := trim(coalesce(p_text, '')); r scheduled_messages; q jsonb;
begin
  if not is_trainer() then raise exception 'Brak dostępu'; end if;
  if p_id is null or not exists (select 1 from clients where id = p_client_id) then raise exception 'Nie ma takiej osoby'; end if;
  if length(txt) = 0 or length(txt) > 2000 then raise exception 'Zła długość wiadomości'; end if;
  if p_due is null or p_due <= push_now() or p_due > push_now() + interval '31 days' then raise exception 'Zła godzina wysyłki'; end if;
  if p_new then
    if (select count(*) from scheduled_messages where client_id = p_client_id and id <> p_id) >= 10 then raise exception 'Najwyżej 10 zaplanowanych wiadomości do jednej osoby'; end if;
    if jsonb_typeof(p_reply_to) = 'object' and length(p_reply_to::text) < 1200 then
      q := jsonb_strip_nulls(jsonb_build_object('id', left(p_reply_to ->> 'id', 60), 'from', case when p_reply_to ->> 'from' in ('client', 'coach') then p_reply_to ->> 'from' end, 'text', left(p_reply_to ->> 'text', 200)));
    end if;
    insert into scheduled_messages (id, client_id, text, reply_to, due_at) values (p_id, p_client_id, txt, q, p_due)
    on conflict (id) do update set text = excluded.text, due_at = excluded.due_at returning * into r;
  else
    update scheduled_messages set text = txt, due_at = p_due where id = p_id and client_id = p_client_id returning * into r;
    if r.id is null then return null; end if;
  end if;
  return to_jsonb(r);
end $$;
revoke all on function public.schedule_message(uuid, text, text, timestamptz, jsonb, boolean) from public, anon;
grant execute on function public.schedule_message(uuid, text, text, timestamptz, jsonb, boolean) to authenticated;

-- Cofnięcie: zwraca treść (wraca do pola pisania) albo null, gdy wiadomość już wyszła.
create or replace function public.cancel_scheduled(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare t text;
begin
  if not is_trainer() then raise exception 'Brak dostępu'; end if;
  delete from scheduled_messages where id = p_id returning text into t;
  return t;
end $$;
revoke all on function public.cancel_scheduled(uuid) from public, anon;
grant execute on function public.cancel_scheduled(uuid) to authenticated;

-- Wysłanie jednej: wiersz znika z kolejki i pojawia się w rozmowie w tej samej transakcji (dokładnie raz).
create or replace function public.scheduled_deliver(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s scheduled_messages; m jsonb; d jsonb;
begin
  delete from scheduled_messages where id = p_id returning * into s;
  if s.id is null then return null; end if;
  select data into d from clients where id = s.client_id for update;
  if d is null then return null; end if; -- podopieczny usunięty
  m := jsonb_strip_nulls(jsonb_build_object('id', 'sched-' || s.id, 'at', push_now(), 'sat', push_now(), 'text', s.text, 'sched', true, 'replyTo', s.reply_to ->> 'id'));
  perform set_config('fitowa.rpc', '1', true);
  update clients
  set data = jsonb_set(data, '{replies}',
        coalesce((select jsonb_agg(x order by ord) from (
          select x, ord from jsonb_array_elements(case when jsonb_typeof(data -> 'replies') = 'array' then data -> 'replies' else '[]'::jsonb end)
            with ordinality t(x, ord) order by ord desc limit 199) q), '[]'::jsonb) || jsonb_build_array(m))
      || jsonb_build_object('schedRev', s.id::text),
      updated_at = now()
  where id = s.client_id;
  -- „Wyślij teraz” trenera: powiadamia wyzwalacz push_clients; harmonogram: tutaj
  if not is_trainer() then perform push_send('client', s.client_id, 'Odpowiedź od trenera', s.text, '/app/', 'reply'); end if;
  return m;
end $$;
revoke all on function public.scheduled_deliver(uuid) from public, anon, authenticated;

create or replace function public.send_scheduled_now(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not is_trainer() then raise exception 'Brak dostępu'; end if;
  return scheduled_deliver(p_id);
end $$;
revoke all on function public.send_scheduled_now(uuid) from public, anon;
grant execute on function public.send_scheduled_now(uuid) to authenticated;

create or replace function public.scheduled_run() returns int
language plpgsql security definer set search_path = public as $$
declare i uuid; n int := 0;
begin
  for i in select id from scheduled_messages where due_at <= push_now() order by due_at, created_at limit 200 for update skip locked loop
    begin
      if scheduled_deliver(i) is not null then n := n + 1; end if;
    exception when others then
      raise warning 'scheduled_run (%): %', i, sqlerrm;
    end;
  end loop;
  return n;
end $$;
revoke all on function public.scheduled_run() from public, anon, authenticated;

-- d) „O czym pogadamy?”: wspólna lista tematów na następny trening. op: add | del | done | undone.
create or replace function public.talk_save(p_client_id text, p_op text, p_id text, p_text text default null) returns void
language plpgsql security definer set search_path = public as $$
declare me text; l jsonb; it jsonb; txt text := regexp_replace(trim(coalesce(p_text, '')), '\s+', ' ', 'g');
begin
  if is_trainer() then me := 'trainer';
  elsif p_client_id in (select my_client_ids()) then me := 'client';
  else raise exception 'Brak dostępu'; end if;
  if coalesce(p_id, '') !~ '^[A-Za-z0-9_-]{1,40}$' then raise exception 'Zły temat'; end if;
  select case when jsonb_typeof(data -> 'talk') = 'array' then data -> 'talk' else '[]'::jsonb end into l from clients where id = p_client_id for update;
  if l is null then raise exception 'Nie ma takiej osoby'; end if;
  select x into it from jsonb_array_elements(l) x where x ->> 'id' = p_id limit 1;
  if p_op = 'add' then
    if it is not null then return; end if;
    if length(txt) = 0 or length(txt) > 200 then raise exception 'Zła długość tematu'; end if;
    if (select count(*) from jsonb_array_elements(l) x where not x ? 'doneAt') >= 20 then raise exception 'Najwyżej 20 tematów naraz'; end if;
    l := l || jsonb_build_array(jsonb_build_object('id', p_id, 'text', txt, 'by', me, 'at', now()));
  elsif p_op = 'del' then
    if it is null then return; end if;
    if me = 'client' and it ->> 'by' <> 'client' then raise exception 'To temat trenera'; end if;
    l := coalesce((select jsonb_agg(x order by o) from jsonb_array_elements(l) with ordinality t(x, o) where x ->> 'id' <> p_id), '[]'::jsonb);
  elsif p_op in ('done', 'undone') then
    if me <> 'trainer' then raise exception 'Odhacza trener'; end if;
    if it is null then return; end if;
    l := (select jsonb_agg(case when x ->> 'id' <> p_id then x when p_op = 'done' then x || jsonb_build_object('doneAt', now()) else x - 'doneAt' end order by o)
          from jsonb_array_elements(l) with ordinality t(x, o));
  else raise exception 'Nieznana zmiana'; end if;
  -- omówione: zostaje 20 ostatnich
  l := coalesce((select jsonb_agg(x order by o) from (
         select x, o, x ? 'doneAt' d, row_number() over (partition by x ? 'doneAt' order by x ->> 'doneAt' desc nulls last, o desc) rn
         from jsonb_array_elements(l) with ordinality t(x, o)) q where not d or rn <= 20), '[]'::jsonb);
  perform set_config('fitowa.rpc', '1', true);
  update clients set data = jsonb_set(data, '{talk}', l), updated_at = now() where id = p_client_id;
end $$;
revoke all on function public.talk_save(text, text, text, text) from public, anon;
grant execute on function public.talk_save(text, text, text, text) to authenticated;

-- e) „Mój plan na gorszy dzień”: ustawia i kasuje (p = null) tylko podopieczny.
create or replace function public.save_bad_day(p_client_id text, p_plan jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare a text := regexp_replace(trim(coalesce(p_plan ->> 'action', '')), '\s+', ' ', 'g');
begin
  if p_client_id is null or p_client_id not in (select my_client_ids()) then raise exception 'Brak dostępu'; end if;
  if p_plan is not null and jsonb_typeof(p_plan) = 'object' then
    if coalesce(p_plan ->> 'time', '') !~ '^(0[6-9]|1\d|2[01]):[0-5]\d$' then raise exception 'Zła godzina'; end if;
    if length(a) = 0 or length(a) > 40 then raise exception 'Zła długość'; end if;
  end if;
  perform set_config('fitowa.rpc', '1', true);
  update clients set data = case when p_plan is null or jsonb_typeof(p_plan) <> 'object' then data - 'badDay'
      else data || jsonb_build_object('badDay', jsonb_build_object('time', p_plan ->> 'time', 'action', a,
             'kind', case when p_plan ->> 'kind' in ('two', 'walk', 'warmup') then p_plan ->> 'kind' else 'own' end, 'at', now())) end,
    updated_at = now()
  where id = p_client_id;
end $$;
revoke all on function public.save_bad_day(text, jsonb) from public, anon;
grant execute on function public.save_bad_day(text, jsonb) to authenticated;

-- Trening z planu na dzień d, który nadal czeka (jak workoutDate i skipStands w aplikacji); null = nic nie czeka.
create or replace function public.waiting_workout(p_client_id text, d date) returns jsonb
language sql stable security definer set search_path = public as $$
  select k
  from plans p,
       jsonb_array_elements(case when jsonb_typeof(p.data -> 'weeks') = 'array' then p.data -> 'weeks' else '[]'::jsonb end) with ordinality wk(w, wi),
       jsonb_array_elements(case when jsonb_typeof(w -> 'workouts') = 'array' then w -> 'workouts' else '[]'::jsonb end) k
  where p.client_id = p_client_id and coalesce(p.data ->> 'template', '') <> 'true'
    and not k ? 'skipped'
    and exists (select 1 from jsonb_array_elements(case when jsonb_typeof(k -> 'exercises') = 'array' then k -> 'exercises' else '[]'::jsonb end) e where trim(coalesce(e ->> 'name', '')) <> '')
    and (((p.data ->> 'active') = 'true' or coalesce(p.data ->> 'extra', '') = 'true') and case
      when (k ->> 'date') ~ '^\d{4}-\d{2}-\d{2}$' then k ->> 'date' = d::text
      when coalesce(p.data ->> 'extra', '') <> 'true' and (p.data ->> 'startDate') ~ '^\d{4}-\d{2}-\d{2}$' and (k ->> 'day') ~ '^[1-7]$'
        then date_trunc('week', (p.data ->> 'startDate')::date)::date + ((wi - 1) * 7 + (k ->> 'day')::int - 1)::int = d
      else false end)
    and not exists (select 1 from sessions s where s.client_id = p_client_id and s.data ->> 'workoutId' = k ->> 'id' and s.data ->> 'date' >= (d - 6)::text)
  limit 1;
$$;
revoke all on function public.waiting_workout(text, date) from public, anon, authenticated;

-- Szacowany czas dwóch pierwszych ćwiczeń (jak athlete/estimate.ts: 40 s serii, przerwa, minuta na zmianę).
create or replace function public.two_exercises_min(k jsonb) returns int
language plpgsql immutable set search_path = public as $$
declare e jsonb; g jsonb; sec numeric := 0; n int; tot int; rs numeric; r text; x text;
begin
  for e in select v from jsonb_array_elements(k -> 'exercises') with ordinality t(v, o) where trim(coalesce(v ->> 'name', '')) <> '' order by o limit 2 loop
    if (e -> 'cardio') = 'true'::jsonb or jsonb_typeof(e -> 'groups') is distinct from 'array' then return null; end if;
    tot := 0; rs := 90;
    for g in select v from jsonb_array_elements(e -> 'groups') v loop
      n := least(30, greatest(1, coalesce(substring(g ->> 'sets' from '\d{1,2}')::int, 1)));
      r := coalesce(nullif(g ->> 'rest', ''), e ->> 'rest', '');
      if r ~ '\d{1,2}:\d{2}' then
        x := substring(r from '\d{1,2}:\d{2}'); rs := split_part(x, ':', 1)::int * 60 + split_part(x, ':', 2)::int;
      elsif r ~ '\d' then
        rs := least(900, replace(substring(r from '\d{1,3}(?:[.,]\d)?'), ',', '.')::numeric);
        if r ~ 'min|''' or rs <= 5 then rs := rs * 60; end if;
      else rs := 90; end if;
      if rs = 0 then rs := 90; end if;
      sec := sec + n * 40 + n * rs; tot := tot + n;
    end loop;
    if tot > 0 then sec := sec - rs + 60; end if;
  end loop;
  return case when sec > 0 then least(180, greatest(3, round(sec / 60)))::int end;
exception when others then return null;
end $$;
revoke all on function public.two_exercises_min(jsonb) from public, anon, authenticated;

create or replace function public.push_bad_day() returns int
language plpgsql security definer set search_path = public as $$
declare
  l timestamp := push_now() at time zone 'Europe/Warsaw'; d date := l::date; r record; k jsonb; mins int; lkey text; n int := 0; since text; sd date;
  dni text[] := array['poniedziałku', 'wtorku', 'środy', 'czwartku', 'piątku', 'soboty', 'niedzieli'];
begin
  for r in
    select c.id, c.data ->> 'athleteLive' live, c.data -> 'badDay' b, c.data cd
    from clients c
    where jsonb_typeof(c.data -> 'badDay') = 'object' and (c.data #>> '{badDay,time}') ~ '^([01]\d|2[0-3]):[0-5]\d$'
      and l::time >= (c.data #>> '{badDay,time}')::time and l < d + (c.data #>> '{badDay,time}')::time + interval '60 minutes'
      and coalesce(c.data ->> 'status', 'aktywny') = 'aktywny'
      and exists (select 1 from push_subscriptions s where s.role = 'client' and s.client_id = c.id)
      and not exists (select 1 from sessions s where s.client_id = c.id and s.data ->> 'date' = d::text)
      -- trening z trenerem jeszcze dziś przed nami albo właśnie trwa
      and not exists (select 1 from appointments a where a.client_id = c.id and a.data ->> 'date' = d::text and a.data ->> 'status' = 'planned'
                      and coalesce(a.data ->> 'kind', '') = '' and coalesce(a.data ->> 'time', '') ~ '^([01]?\d|2[0-3]):[0-5]\d$'
                      and d + (a.data ->> 'time')::time > l - interval '90 minutes')
      and not client_absent(c.data, d)
  loop
    begin
      -- trenuje właśnie teraz (znacznik żyje 4 godziny, jak w aplikacji)
      continue when coalesce((r.cd #>> '{athleteLive,at}')::timestamptz > push_now() - interval '4 hours', false)
                 or coalesce((r.cd #>> '{liveBy,at}')::timestamptz > push_now() - interval '4 hours', false);
      -- plan zapisany dziś już po tej godzinie: zaczyna działać od jutra
      continue when (r.b ->> 'at')::timestamptz at time zone 'Europe/Warsaw' > d + (r.b ->> 'time')::time;
      k := waiting_workout(r.id, d);
      continue when k is null;
      lkey := 'badday:' || r.id || ':' || d;
      insert into push_log (key, at) values (lkey, now()) on conflict (key) do nothing;
      continue when not found; -- dziś już było
      -- w ciszy nocnej nie wysyłamy i nie odkładamy na rano: rano to zdanie nie ma sensu
      mins := case when r.b ->> 'kind' = 'two' then two_exercises_min(k) end;
      sd := ((r.b ->> 'at')::timestamptz at time zone 'Europe/Warsaw')::date;
      since := case when sd = d then 'z dzisiaj' when d - sd < 7 then (case when extract(isodow from sd) = 3 then 'ze ' else 'z ' end) || dni[extract(isodow from sd)::int]
                    else 'z ' || to_char(sd, 'DD.MM') end;
      perform push_send_awake('client', r.id, '„Zrobię ' || (r.b ->> 'action') || ' i na tym koniec.”',
        'Twoje słowa ' || since || '.' || coalesce(' Ok. ' || mins || ' min.', ''), '/app/', 'badday');
      n := n + 1;
    exception when others then
      raise warning 'push_bad_day (%): %', r.id, sqlerrm;
    end;
  end loop;
  return n;
end $$;
revoke all on function public.push_bad_day() from public, anon, authenticated;

-- Jak push_send, ale tylko do osób, które nie mają teraz ciszy (nic nie czeka na rano).
create or replace function public.push_send_awake(p_role text, p_client_id text, p_title text, p_body text, p_url text, p_tag text) returns void
language plpgsql security definer set search_path = public as $$
declare subs jsonb;
begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'net' and p.proname = 'http_post') then return; end if;
  select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'keys', s.keys)) into subs
  from push_subscriptions s
  where s.role = p_role and p_role = 'client' and s.client_id = p_client_id and not push_quiet_at(push_prefs_json(s.user_id), push_now());
  if subs is not null then perform push_post(subs, p_title, p_body, p_url, p_tag); end if;
end $$;
revoke all on function public.push_send_awake(text, text, text, text, text, text) from public, anon, authenticated;

-- f) Harmonogram co 5 minut: zaplanowane wiadomości, koniec ciszy, plan na gorszy dzień. Zadania godzinowe bez zmian.
create or replace function public.push_minute_tick() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform scheduled_run();
  perform push_bad_day();
  perform push_release();
exception when others then
  raise warning 'push_minute_tick: %', sqlerrm;
end $$;
revoke all on function public.push_minute_tick() from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('fitowa-push-minute', '*/5 * * * *', 'select public.push_minute_tick()');
  else
    raise notice 'pg_cron nie jest włączone: zaplanowane wiadomości i cisza nocna nie zadziałają (Database → Extensions → pg_cron, potem uruchom sekcję 72 ponownie).';
  end if;
end $$;

-- Połączone aplikacje (sekcja 33) nic tu nie zapiszą.
do $$
declare t text;
begin
  foreach t in array array['push_prefs', 'push_held', 'scheduled_messages'] loop
    execute format('drop trigger if exists zz_block_oauth_writes on public.%I', t);
    execute format('create trigger zz_block_oauth_writes before insert or update or delete on public.%I for each row execute function public.block_oauth_writes()', t);
  end loop;
end $$;
notify pgrst, 'reload schema';

-- ------------------------------------------------------------------------------------------------------------
-- 71. Drobne ustawienia widoku podopiecznego zapisane na koncie (clients.data.uiPrefs): id ostatniej karty „Co się
--     zmieniło w planie” zamkniętej przez „Jasne” (planNotice) i pełny zapis treningu mimo prostego opisu (fullWords).
--     Zapisuje tylko sam podopieczny i tylko u siebie; anon i trener nic. Zapis profilu przez trenera tej listy nie
--     nadpisuje (strażnik guard_client_entries71). Nowa funkcja, żadna istniejąca się nie zmienia. Można uruchomić ponownie.
-- ------------------------------------------------------------------------------------------------------------
create or replace function public.save_client_ui(p_client_id text, p_kind text, p_entry jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  k text;
  v text;
begin
  perform set_config('fitowa.rpc', '1', true); -- zapis przez funkcję podopiecznego (jak save_day_extra)
  if p_client_id is null or p_client_id not in (select my_client_ids()) then raise exception 'Brak dostępu'; end if;
  if p_kind is distinct from 'uiPrefs' then raise exception 'Nieznany rodzaj wpisu: %', p_kind; end if;
  if jsonb_typeof(p_entry) is distinct from 'object' then raise exception 'Nieprawidłowy wpis'; end if;
  k := p_entry ->> 'id';
  v := coalesce(p_entry ->> 'value', '');
  if k is null or k not in ('planNotice', 'fullWords') then raise exception 'Nieznane ustawienie'; end if;
  if v !~ '^[A-Za-z0-9_-]{0,64}$' then raise exception 'Zła wartość'; end if;
  update clients
  set data = jsonb_set(data, array['uiPrefs'],
        coalesce((select jsonb_agg(x order by ord)
                  from jsonb_array_elements(case when jsonb_typeof(data -> 'uiPrefs') = 'array' then data -> 'uiPrefs' else '[]'::jsonb end)
                    with ordinality t(x, ord)
                  where x ->> 'id' in ('planNotice', 'fullWords') and x ->> 'id' <> k), '[]'::jsonb)
        || jsonb_build_array(jsonb_build_object('id', k, 'value', v))),
      updated_at = now()
  where id = p_client_id;
end $$;
revoke all on function public.save_client_ui(text, text, jsonb) from public, anon;
grant execute on function public.save_client_ui(text, text, jsonb) to authenticated;

-- Strażnik: listę uiPrefs zmienia tylko save_client_ui (zapis całego profilu przez trenera jej nie cofa).
create or replace function public.guard_client_entries71() returns trigger
language plpgsql set search_path = public as $$
begin
  if coalesce(current_setting('fitowa.rpc', true), '') = '1' then return new; end if;
  new.data := (new.data - 'uiPrefs')
    || case when old.data ? 'uiPrefs' then jsonb_build_object('uiPrefs', old.data -> 'uiPrefs') else '{}'::jsonb end;
  return new;
end $$;
drop trigger if exists guard_client_entries71 on public.clients;
create trigger guard_client_entries71 before update on public.clients
  for each row execute function public.guard_client_entries71();
notify pgrst, 'reload schema';

-- ------------------------------------------------------------------------------------------------------------
-- 74. (styczeń 2027) Ustawienia podopiecznego i „Co było inaczej”. Można uruchomić ponownie.
--     a) clients.data.prefs: krótkie wybory podopiecznego, po jednym wpisie na rodzaj (id):
--          newStart   { from, praise, showLife }   data nowego startu rekordów (bez powodu)
--          hideWeight { on }                       „Nie pokazuj mi wagi”
--          illness    { absence, step, at, done }  krok powrotu po chorobie (bez odpowiedzi na pytania)
--        Zapisuje podopieczny (tylko u siebie) albo trener: save_athlete_pref. Zapis całego profilu przez
--        trenera tej listy nie cofa (strażnik guard_client_entries74). Współpracownicy jej nie dostają
--        (staff_client_view oddaje tylko wymienione pola, prefs wśród nich nie ma).
--     b) client_day_tags: znaczniki dnia (alkohol, podróż, nocna zmiana, stres) w OSOBNEJ tabeli, bo clients
--        trener czyta w całości. Czyta i pisze tylko sam podopieczny. Trener dostaje je wyłącznie z funkcji
--        day_tags_for_trainer: zwykłe znaczniki, gdy share = true, alkohol tylko przy osobnej zgodzie
--        (share_alcohol = true, domyślnie false). Dzień, w którym jest tylko ukryty alkohol, w ogóle nie
--        wychodzi z bazy, więc trener nie wie nawet, że coś ukryto.
-- ------------------------------------------------------------------------------------------------------------
create or replace function public.save_athlete_pref(p_client_id text, p_kind text, p_entry jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  k text;
  e jsonb;
begin
  perform set_config('fitowa.rpc', '1', true); -- zapis przez funkcję podopiecznego (jak save_day_extra)
  if not (coalesce(is_trainer(), false) or p_client_id in (select my_client_ids())) then raise exception 'Brak dostępu'; end if;
  if p_kind is distinct from 'prefs' then raise exception 'Nieznany rodzaj wpisu: %', p_kind; end if;
  if jsonb_typeof(p_entry) is distinct from 'object' or pg_column_size(p_entry) > 2048 then raise exception 'Nieprawidłowy wpis'; end if;
  k := p_entry ->> 'id';
  if k = 'newStart' then
    e := jsonb_build_object('id', k);
    if jsonb_typeof(p_entry -> 'from') = 'string' then
      if (p_entry ->> 'from') !~ '^\d{4}-\d{2}-\d{2}$' or (p_entry ->> 'from')::date > current_date + 1 then raise exception 'Zła data'; end if;
      e := e || jsonb_build_object('from', p_entry ->> 'from',
        'praise', coalesce(p_entry -> 'praise' <> 'false'::jsonb, true),
        'showLife', coalesce(p_entry -> 'showLife' <> 'false'::jsonb, true));
    end if;
  elsif k = 'hideWeight' then
    e := jsonb_build_object('id', k, 'on', coalesce(p_entry -> 'on' = 'true'::jsonb, false));
  elsif k = 'illness' then
    if coalesce(p_entry ->> 'absence', '') !~ '^[A-Za-z0-9_-]{1,64}$' or coalesce(p_entry ->> 'step', '') !~ '^[123]$'
       or coalesce(p_entry ->> 'at', '') !~ '^\d{4}-\d{2}-\d{2}$' or (p_entry ->> 'at')::date > current_date + 1 then
      raise exception 'Nieprawidłowy krok powrotu'; end if;
    e := jsonb_build_object('id', k, 'absence', p_entry ->> 'absence', 'step', (p_entry ->> 'step')::int, 'at', p_entry ->> 'at',
      'done', coalesce(p_entry -> 'done' = 'true'::jsonb, false));
  else
    raise exception 'Nieznane ustawienie';
  end if;
  update clients
  set data = jsonb_set(data, array['prefs'],
        coalesce((select jsonb_agg(x order by ord)
                  from jsonb_array_elements(case when jsonb_typeof(data -> 'prefs') = 'array' then data -> 'prefs' else '[]'::jsonb end) with ordinality t(x, ord)
                  where x ->> 'id' in ('newStart', 'hideWeight', 'illness') and x ->> 'id' <> k), '[]'::jsonb)
        || jsonb_build_array(e)),
      updated_at = now()
  where id = p_client_id;
end $$;
revoke all on function public.save_athlete_pref(text, text, jsonb) from public, anon;
grant execute on function public.save_athlete_pref(text, text, jsonb) to authenticated;

-- Strażnik: listę prefs zmienia tylko save_athlete_pref.
create or replace function public.guard_client_entries74() returns trigger
language plpgsql set search_path = public as $$
begin
  if coalesce(current_setting('fitowa.rpc', true), '') = '1' then return new; end if;
  new.data := (new.data - 'prefs')
    || case when old.data ? 'prefs' then jsonb_build_object('prefs', old.data -> 'prefs') else '{}'::jsonb end;
  return new;
end $$;
revoke all on function public.guard_client_entries74() from public, anon, authenticated;
drop trigger if exists guard_client_entries74 on public.clients;
create trigger guard_client_entries74 before update on public.clients
  for each row execute function public.guard_client_entries74();

create table if not exists public.client_day_tags (
  client_id text not null references public.clients(id) on delete cascade,
  date date not null check (date >= date '2020-01-01'),
  tags text[] not null default '{}' check (tags <@ array['alkohol', 'podroz', 'nocna', 'stres']::text[] and cardinality(tags) <= 4),
  share boolean not null default true,
  share_alcohol boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (client_id, date)
);
alter table public.client_day_tags enable row level security;
drop policy if exists trainer_all on public.client_day_tags;
drop policy if exists own_day_tags on public.client_day_tags;
create policy own_day_tags on public.client_day_tags for all to authenticated
  using (client_id in (select public.my_client_ids()))
  with check (client_id in (select public.my_client_ids()));
revoke all on public.client_day_tags from public, anon, authenticated;
grant select, insert, update, delete on public.client_day_tags to authenticated;
-- połączone aplikacje (sekcja 33) tylko czytają, także tę tabelę
drop trigger if exists zz_block_oauth_writes on public.client_day_tags;
create trigger zz_block_oauth_writes before insert or update or delete on public.client_day_tags
  for each row execute function public.block_oauth_writes();

create or replace function public.day_tags_for_trainer(p_client_id text) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('date', d.date, 'tags', to_jsonb(d.seen)) order by d.date), '[]'::jsonb)
  from (
    select t.date, array(select x from unnest(t.tags) x where case when x = 'alkohol' then t.share_alcohol else t.share end) as seen
    from client_day_tags t
    where t.client_id = p_client_id and t.date > current_date - 400 and (select public.is_trainer())
  ) d
  where cardinality(d.seen) > 0;
$$;
revoke all on function public.day_tags_for_trainer(text) from public, anon;
grant execute on function public.day_tags_for_trainer(text) to authenticated;
notify pgrst, 'reload schema';
