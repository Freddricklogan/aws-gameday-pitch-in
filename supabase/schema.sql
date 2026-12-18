-- AWS GameDay Pitch-In: database schema, security and seed data
-- Run once in the Supabase SQL editor.

-- ---------- Tables ----------
create table if not exists public.items (
  id            bigint generated always as identity primary key,
  sort_order    int not null default 0,
  category      text not null,
  name          text not null,
  description   text,
  qty_needed    int not null check (qty_needed >= 0),
  unit_price    numeric(10,2) not null default 0 check (unit_price >= 0),
  allowed_methods text[] not null default '{pay}',
  example_url   text,
  active        boolean not null default true,
  created_at    timestamptz not null default now()
);

create table if not exists public.pledges (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  item_id       bigint references public.items(id) on delete set null,
  custom_item   text check (char_length(custom_item) <= 200),
  method        text not null check (method in ('pay','bring','ship','donate','volunteer')),
  quantity      int not null default 1 check (quantity between 1 and 500),
  first_name    text not null check (char_length(first_name) between 1 and 60),
  last_name     text not null check (char_length(last_name) between 1 and 60),
  email         text not null check (char_length(email) <= 254 and email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  organization  text check (char_length(organization) <= 120),
  phone         text check (char_length(phone) <= 40),
  note          text check (char_length(note) <= 1000),
  est_value     numeric(10,2) check (est_value >= 0 and est_value < 100000),
  show_on_wall  boolean not null default true,
  status        text not null default 'pledged' check (status in ('pledged','confirmed','received','cancelled')),
  constraint item_or_custom check (item_id is not null or char_length(coalesce(custom_item,'')) > 0)
);
create index if not exists pledges_item_idx on public.pledges(item_id);
create index if not exists pledges_created_idx on public.pledges(created_at desc);

create table if not exists public.admins (email text primary key);
insert into public.admins(email) values ('flogan1@illinoistech.edu') on conflict do nothing;

-- ---------- Helpers ----------
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.admins a
    where lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;
grant execute on function public.is_admin() to anon, authenticated;

-- Basic abuse guard: at most 10 pledges per email per hour; new pledges always start as 'pledged'
create or replace function public.pledge_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    new.status := 'pledged';
    new.created_at := now();
    if (select count(*) from public.pledges p
        where lower(p.email) = lower(new.email) and p.created_at > now() - interval '1 hour') >= 10 then
      raise exception 'Too many pledges from this email in the last hour. Please try again later.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists pledge_guard on public.pledges;
create trigger pledge_guard before insert on public.pledges for each row execute function public.pledge_guard();

-- ---------- Row Level Security ----------
alter table public.items   enable row level security;
alter table public.pledges enable row level security;
alter table public.admins  enable row level security;

drop policy if exists items_public_read on public.items;
create policy items_public_read on public.items for select to anon, authenticated
  using (active or public.is_admin());
drop policy if exists items_admin_write on public.items;
create policy items_admin_write on public.items for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists pledges_anyone_insert on public.pledges;
create policy pledges_anyone_insert on public.pledges for insert to anon, authenticated
  with check (true);
drop policy if exists pledges_admin_read on public.pledges;
create policy pledges_admin_read on public.pledges for select to authenticated using (public.is_admin());
drop policy if exists pledges_admin_update on public.pledges;
create policy pledges_admin_update on public.pledges for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists pledges_admin_delete on public.pledges;
create policy pledges_admin_delete on public.pledges for delete to authenticated using (public.is_admin());
-- admins table: no policies, so it is never readable through the API.

grant usage on schema public to anon, authenticated;
grant select on public.items to anon, authenticated;
grant insert, update, delete on public.items to authenticated;
grant insert on public.pledges to anon, authenticated;
grant select, update, delete on public.pledges to authenticated;

-- ---------- Public wall (no emails, phones, last names or notes) ----------
create or replace function public.public_pledges()
returns table (id uuid, created_at timestamptz, item_id bigint, custom_item text,
               method text, quantity int, display_name text, organization text)
language sql stable security definer set search_path = public as $$
  select p.id, p.created_at, p.item_id,
         case when p.item_id is null then p.custom_item end,
         p.method, p.quantity,
         case when p.show_on_wall then p.first_name else 'Anonymous' end,
         case when p.show_on_wall then nullif(p.organization, '') end
  from public.pledges p
  where p.status <> 'cancelled'
  order by p.created_at desc
  limit 1000;
$$;
revoke all on function public.public_pledges() from public;
grant execute on function public.public_pledges() to anon, authenticated;

-- ---------- Seed: what the event needs (estimates checked Dec 2026) ----------
insert into public.items (sort_order, category, name, description, qty_needed, unit_price, allowed_methods, example_url)
select * from (values
 (10,'Prizes and giveaways','Illinois Tech hoodie','Gildan Heavy Blend hoodie from the official Illinois Tech Gear store (made to order).',5,42.00,'{pay,ship}'::text[],'https://bncvirtualmerch.com/illinois-tech'),
 (20,'Prizes and giveaways','Illinois Tech T-shirt','Gildan Softstyle tee. A tee for every student (about 100) is a stretch goal.',10,22.95,'{pay,ship}','https://bncvirtualmerch.com/illinois-tech'),
 (30,'Prizes and giveaways','Illinois Tech drawstring backpack','Oakley Team Issue drawstring backpack.',5,25.95,'{pay,ship}','https://bncvirtualmerch.com/illinois-tech'),
 (40,'Prizes and giveaways','Illinois Tech ceramic mug','15 oz mug from the official store.',5,21.95,'{pay,ship}','https://bncvirtualmerch.com/illinois-tech'),
 (50,'Prizes and giveaways','Illinois Tech spiral notebook','Ruled spiral notebook from the official store.',5,13.50,'{pay,ship}','https://bncvirtualmerch.com/illinois-tech/product/vsp/SP40003'),
 (60,'Team awards','Gold medals with neck ribbon (24-pack)','Enough for the top 3 teams (5 students each), plus spares.',1,31.99,'{pay,ship}','https://www.kohls.com/product/prd-6690640/24-pack-gold-medals-for-all-ages-15-participation-awards-153-neck-ribbon.jsp'),
 (70,'Team awards','First-place team trophy','1st Place Champion trophy for the winning team.',1,11.99,'{pay,ship}','https://k2awards.com/products/1st-place-champion-trophy-6126g'),
 (80,'Team awards','Gold cup trophies (12-pack)','4 in. trophies for the teams our alumni judges pick, with spares.',1,14.99,'{pay,bring,ship}','https://www.target.com/p/playbees-plastic-golden-cup-trophy-12-pack-4-inch/-/A-1000148725'),
 (100,'Team awards','Red certificate holders (50-pack)','For winners and speaker thank-you certificates.',1,32.99,'{pay,bring,ship}','https://www.walmart.com/ip/5648309496'),
 (110,'Food and drinks','Large pizza','Pepperoni, sausage, cheese or veggie. Bringing pizza means having it delivered to Hermann Hall by 11:45 a.m. on event day; we will confirm details with you.',19,31.58,'{pay,bring}',null),
 (120,'Food and drinks','Boxed sandwich lunch','Wrap, chips, fruit, cookie and water, ordered through campus catering.',24,13.51,'{pay}',null),
 (130,'Food and drinks','Soda, 24-pack of cans','12 oz cans, any brand.',5,10.64,'{pay,bring}','https://www.walmart.com/ip/16504562'),
 (140,'Food and drinks','Chips variety pack','18 single-serve bags.',4,9.99,'{pay,bring,ship}','https://www.target.com/s?searchTerm=frito+lay+variety+pack+chips'),
 (150,'Food and drinks','Party-size candy bag','About 60 pieces.',2,10.29,'{pay,bring,ship}','https://www.target.com/p/mars-minis-chocolate-favorites-variety-candy-pack-party-size-21-82oz/-/A-90037479'),
 (160,'Event space','Event services: AV, linens and staff','Ballroom audio-visual setup, linens and event staff.',1,499.10,'{pay}',null)
) as v(sort_order, category, name, description, qty_needed, unit_price, allowed_methods, example_url)
where not exists (select 1 from public.items);
