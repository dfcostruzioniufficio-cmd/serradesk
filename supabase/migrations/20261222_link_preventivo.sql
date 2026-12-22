-- Link del preventivo con il tasto "Accetto" (facoltativo: il PDF resta
-- com'era). Il serramentista crea un indirizzo segreto dalla pagina Ordini; il
-- cliente lo apre senza account, vede il preventivo e puo' accettarlo.
--
-- Regole:
-- - il link mostra la copia del momento in cui e' stato creato;
-- - vale 15 giorni, come la validita' scritta nel PDF;
-- - se il preventivo cambia, il link non ancora accettato si spegne da solo:
--   il cliente non puo' accettare un prezzo che non c'e' piu';
-- - la tabella si legge solo dal proprietario e si scrive solo con le funzioni
--   qui sotto.

create table if not exists public.preventivi_link (
  id uuid primary key default gen_random_uuid(),
  token text not null unique,
  ordine_id uuid not null references public.ordini(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  copia jsonb not null,
  totale numeric not null,
  creato_il timestamptz not null default now(),
  scade_il timestamptz not null default now() + interval '15 days',
  spento_il timestamptz,
  spento_perche text check (spento_perche in ('mano', 'modifica', 'nuovo')),
  accettato_il timestamptz,
  accettato_nome text,
  -- Il preventivo e' stato modificato dopo il si' del cliente.
  cambiato_dopo boolean not null default false
);
create index if not exists preventivi_link_ordine on public.preventivi_link (ordine_id);
create index if not exists preventivi_link_utente on public.preventivi_link (user_id);

alter table public.preventivi_link enable row level security;
revoke all on public.preventivi_link from anon, authenticated;
grant select on public.preventivi_link to authenticated;
grant all on public.preventivi_link to service_role;

drop policy if exists "Link_Select" on public.preventivi_link;
create policy "Link_Select" on public.preventivi_link
  for select to authenticated using ((select auth.uid()) = user_id);

-- Il contenuto che conta per il cliente: tutto tranne gli acconti, che si
-- registrano dopo e non cambiano il preventivo.
create or replace function public.preventivo_senza_acconti(p_items jsonb)
returns jsonb
language sql
immutable
set search_path = public, pg_temp
as $$
  select case when jsonb_typeof(p_items) = 'array' then (
    select coalesce(jsonb_agg(
      case when jsonb_typeof(e) = 'object' and e ->> 'type' = 'metadata' then e - 'pagamenti' else e end
      order by n), '[]'::jsonb)
    from jsonb_array_elements(p_items) with ordinality as t(e, n)
  ) else p_items end;
$$;

create or replace function public.spegni_link_se_cambia()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.totale is distinct from old.totale
     or new.cliente is distinct from old.cliente
     or public.preventivo_senza_acconti(new.items) is distinct from public.preventivo_senza_acconti(old.items) then
    update public.preventivi_link
    set spento_il = now(), spento_perche = 'modifica'
    where ordine_id = new.id and spento_il is null and accettato_il is null;
    update public.preventivi_link
    set cambiato_dopo = true
    where ordine_id = new.id and accettato_il is not null and not cambiato_dopo;
  end if;
  return new;
end;
$$;

drop trigger if exists ordini_spegni_link on public.ordini;
create trigger ordini_spegni_link
  after update on public.ordini
  for each row execute function public.spegni_link_se_cambia();

create or replace function public.link_preventivo_crea(p_ordine_id uuid, p_copia jsonb)
returns table (token text, scade_il timestamptz)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ordine public.ordini%rowtype;
  v_totale numeric;
begin
  if auth.uid() is null or not public.is_active_paid_user() then
    raise exception 'abbonamento non attivo';
  end if;

  select * into v_ordine from public.ordini o
  where o.id = p_ordine_id and o.user_id = auth.uid()
  for update;
  if not found then raise exception 'preventivo non trovato'; end if;

  if coalesce(v_ordine.stato, 'Bozza') not in ('Bozza', 'Bozza (Stampata)', 'Bozza dal Web', 'Inviato') then
    raise exception 'preventivo gia confermato';
  end if;

  if p_copia is null or jsonb_typeof(p_copia) <> 'object'
     or jsonb_typeof(p_copia -> 'quoteData') is distinct from 'object'
     or jsonb_typeof(p_copia -> 'quoteData' -> 'items') is distinct from 'array'
     or jsonb_typeof(p_copia -> 'quoteData' -> 'totalePreventivo') is distinct from 'number'
     or length(p_copia::text) > 6000000 then
    raise exception 'copia non valida';
  end if;

  -- La copia deve dire lo stesso prezzo che c'e' in archivio adesso: una
  -- pagina rimasta aperta da prima manderebbe il prezzo vecchio.
  v_totale := (p_copia -> 'quoteData' ->> 'totalePreventivo')::numeric;
  if abs(v_totale - coalesce(v_ordine.totale, 0)) > 0.01 then
    raise exception 'totale diverso';
  end if;

  update public.preventivi_link l
  set spento_il = now(), spento_perche = 'nuovo'
  where l.ordine_id = p_ordine_id and l.spento_il is null and l.accettato_il is null;

  update public.ordini o
  set stato = 'Inviato', inviato_at = now()
  where o.id = p_ordine_id;

  return query
  insert into public.preventivi_link as l (token, ordine_id, user_id, copia, totale)
  values (
    replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
    p_ordine_id, auth.uid(), p_copia, v_ordine.totale
  )
  returning l.token, l.scade_il;
end;
$$;

create or replace function public.link_preventivo_spegni(p_ordine_id uuid)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.preventivi_link
  set spento_il = now(), spento_perche = 'mano'
  where ordine_id = p_ordine_id and user_id = auth.uid() and spento_il is null;
$$;

-- Quello che vede chi apre il link. Se non e' valido si dice solo il perche',
-- senza far uscire niente del preventivo.
create or replace function public.link_preventivo_leggi(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  l public.preventivi_link%rowtype;
begin
  select * into l from public.preventivi_link where token = p_token;
  if not found then return jsonb_build_object('esito', 'inesistente'); end if;
  if l.spento_il is not null then
    return jsonb_build_object('esito', case when l.spento_perche = 'mano' then 'spento' else 'aggiornato' end);
  end if;
  if l.accettato_il is null and l.scade_il <= now() then
    return jsonb_build_object('esito', 'scaduto');
  end if;
  return jsonb_build_object(
    'esito', case when l.accettato_il is null then 'valido' else 'accettato' end,
    'copia', l.copia,
    -- Il logo pesa e non fa parte dell'accordo: si legge quello attuale.
    'logo', (select s.logo_base64 from public.user_settings s where s.user_id = l.user_id limit 1),
    'creato_il', l.creato_il,
    'scade_il', l.scade_il,
    'accettato_il', l.accettato_il,
    'accettato_nome', l.accettato_nome
  );
end;
$$;

create or replace function public.link_preventivo_accetta(p_token text, p_nome text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ordine_id uuid;
  v_nome text := btrim(regexp_replace(coalesce(p_nome, ''), '\s+', ' ', 'g'));
  l public.preventivi_link%rowtype;
begin
  select k.ordine_id into v_ordine_id from public.preventivi_link k where k.token = p_token;
  if not found then return jsonb_build_object('esito', 'inesistente'); end if;

  -- Prima il preventivo e poi il link, nello stesso ordine di chi lo modifica:
  -- se il serramentista sta salvando un prezzo nuovo si aspetta che finisca, e
  -- il link risulta gia' spento.
  perform 1 from public.ordini o where o.id = v_ordine_id for update;
  select * into l from public.preventivi_link k where k.token = p_token for update;
  if not found then return jsonb_build_object('esito', 'inesistente'); end if;

  if l.spento_il is not null or l.accettato_il is not null or l.scade_il <= now() then
    return public.link_preventivo_leggi(p_token);
  end if;

  if length(v_nome) < 3 or length(v_nome) > 120 then
    raise exception 'nome non valido';
  end if;

  update public.preventivi_link k
  set accettato_il = now(), accettato_nome = v_nome
  where k.id = l.id;

  -- Mai indietro: se il lavoro e' gia' in produzione lo stato resta quello.
  update public.ordini o
  set stato = 'Confermato'
  where o.id = v_ordine_id
    and coalesce(o.stato, 'Bozza') in ('Bozza', 'Bozza (Stampata)', 'Bozza dal Web', 'Inviato');

  return public.link_preventivo_leggi(p_token);
end;
$$;

revoke all on function public.preventivo_senza_acconti(jsonb) from public, anon, authenticated;
revoke all on function public.spegni_link_se_cambia() from public, anon, authenticated;
revoke all on function public.link_preventivo_crea(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.link_preventivo_spegni(uuid) from public, anon, authenticated;
revoke all on function public.link_preventivo_leggi(text) from public, anon, authenticated;
revoke all on function public.link_preventivo_accetta(text, text) from public, anon, authenticated;

grant execute on function public.link_preventivo_crea(uuid, jsonb) to authenticated;
grant execute on function public.link_preventivo_spegni(uuid) to authenticated;
grant execute on function public.link_preventivo_leggi(text) to anon, authenticated;
grant execute on function public.link_preventivo_accetta(text, text) to anon, authenticated;

notify pgrst, 'reload schema';
