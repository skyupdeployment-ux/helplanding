-- Helppora database for Supabase (Postgres).
-- Run this once: Supabase dashboard > SQL Editor > New query > paste everything > Run.
-- It is safe to run again: it only adds what is missing.

-- ============ Bookings and enquiries (also used by the Cloudflare version) ============
create table if not exists public.bookings (
  booking_id         text primary key,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz,
  source             text not null default 'popup',   -- 'popup' (service popup) or 'form' (Book Now form)
  section            text,
  service_name       text,
  customer_name      text,
  mobile             text,
  email              text,
  location           text,
  preferred_date     text,
  preferred_time     text,
  notes              text,
  amount             integer,
  total              integer,
  payment_method     text,
  transaction_id     text,
  status             text,
  razorpay_order_id  text
);
alter table public.bookings add column if not exists razorpay_order_id text;
alter table public.bookings add column if not exists lead_status text not null default 'New';
alter table public.bookings add column if not exists assigned_to text not null default '';
create index if not exists bookings_created_at_idx on public.bookings (created_at desc);
create index if not exists bookings_razorpay_order_idx on public.bookings (razorpay_order_id);

create table if not exists public.booking_notes (
  id          uuid primary key default gen_random_uuid(),
  booking_id  text not null references public.bookings(booking_id) on delete cascade,
  at          timestamptz not null default now(),
  by          text not null,
  text        text not null
);
create index if not exists booking_notes_booking_idx on public.booking_notes (booking_id, at);

-- ============ Admin accounts, sessions, reset links, audit trail ============
create table if not exists public.admin_users (
  id                   uuid primary key default gen_random_uuid(),
  email                text not null unique,
  name                 text not null default '',
  role                 text not null default 'admin' check (role in ('owner', 'admin')),
  password_hash        text not null,                   -- scrypt hash, never the password
  created_at           timestamptz not null default now(),
  password_changed_at  timestamptz default now(),
  failed_logins        integer not null default 0,
  locked_until         timestamptz,
  disabled             boolean not null default false,
  last_login_at        timestamptz
);
create table if not exists public.admin_sessions (
  token_hash           text primary key,                -- hash of the cookie value, never the value itself
  user_id              uuid not null references public.admin_users(id) on delete cascade,
  created_at           timestamptz not null default now(),
  last_active_at       timestamptz not null default now(),
  expires_at           timestamptz not null,            -- idle expiry, moves forward with activity
  absolute_expires_at  timestamptz not null,            -- hard limit
  ip                   text,
  ua                   text
);
create index if not exists admin_sessions_user_idx on public.admin_sessions (user_id);
create index if not exists admin_sessions_expires_idx on public.admin_sessions (expires_at);
create table if not exists public.admin_reset_tokens (
  token_hash  text primary key,
  user_id     uuid not null references public.admin_users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  used_at     timestamptz
);
create table if not exists public.admin_audit (
  id          bigint generated always as identity primary key,
  type        text not null,
  user_id     uuid,
  email       text,
  ip          text,
  ua          text,
  detail      text,
  created_at  timestamptz not null default now()
);
create index if not exists admin_audit_created_idx on public.admin_audit (created_at desc);

-- ============ Notifications, WhatsApp chats, uploaded files ============
create table if not exists public.notifications (
  id          uuid primary key default gen_random_uuid(),
  type        text not null,
  title       text not null,
  body        text,
  link        text,
  created_at  timestamptz not null default now(),
  read        boolean not null default false,
  read_at     timestamptz
);
create index if not exists notifications_created_idx on public.notifications (created_at desc);
create table if not exists public.wa_conversations (
  id                 uuid primary key default gen_random_uuid(),
  wa_id              text not null unique,
  name               text,
  created_at         timestamptz not null default now(),
  last_message_at    timestamptz,
  last_message_text  text,
  last_direction     text,
  unread             integer not null default 0,
  assigned_to        text not null default ''
);
create index if not exists wa_conversations_last_idx on public.wa_conversations (last_message_at desc);
create table if not exists public.wa_messages (
  id               uuid primary key default gen_random_uuid(),
  conversation_id  uuid not null references public.wa_conversations(id) on delete cascade,
  wa_message_id    text unique,
  direction        text not null check (direction in ('in', 'out')),
  type             text,
  text             text,
  media            jsonb,
  timestamp        timestamptz not null,
  status           text,
  error            text,
  sent_by          text
);
create index if not exists wa_messages_conv_idx on public.wa_messages (conversation_id, timestamp);
create table if not exists public.admin_files (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  category     text not null default 'General',
  mime         text not null,
  size         bigint not null,
  uploaded_by  text not null,
  uploaded_at  timestamptz not null default now(),
  storage      text not null default 'database'        -- 'database' or 'supabase' (Supabase Storage)
);
create index if not exists admin_files_uploaded_idx on public.admin_files (uploaded_at desc);
create table if not exists public.admin_file_blobs (
  file_id  uuid primary key references public.admin_files(id) on delete cascade,
  data     bytea not null
);

-- ============ Customer accounts (website sign-up / log-in) ============
create table if not exists public.customers (
  id                uuid primary key default gen_random_uuid(),
  email             text not null unique,
  name              text not null,
  mobile            text not null,
  location          text not null,
  password_hash     text not null,                   -- scrypt hash, never the password
  created_at        timestamptz not null default now(),
  failed_logins     integer not null default 0,
  locked_until      timestamptz,
  disabled          boolean not null default false,
  last_login_at     timestamptz
);
create table if not exists public.customer_sessions (
  token_hash   text primary key,                     -- hash of the cookie value, never the value itself
  customer_id  uuid not null references public.customers(id) on delete cascade,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  ip           text,
  ua           text
);
create index if not exists customer_sessions_customer_idx on public.customer_sessions (customer_id);
create index if not exists customer_sessions_expires_idx on public.customer_sessions (expires_at);

-- ============ Shop: services, cart, orders, subscriptions, UPI payments ============
-- Small key/value table for one-time flags (e.g. "the built-in services were copied in already").
create table if not exists public.app_meta (
  key    text primary key,
  value  text not null
);

-- The service catalogue is managed by admins (Admin > Services). The first server start copies the built-in list in once.
create table if not exists public.services (
  id          text primary key,
  manager     text not null check (manager in ('inside', 'outside')),
  name        text not null,
  short       text not null default '',
  description text not null default '',
  details     jsonb not null default '[]'::jsonb,
  amount      integer not null check (amount >= 0),           -- price in INR
  image_url   text not null default '',
  active      boolean not null default true,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz
);

-- Exactly two plans. A plan with price 0 is "not priced yet" and cannot be bought until an admin sets its price.
create table if not exists public.subscription_plans (
  plan           text primary key check (plan in ('weekly', 'monthly')),
  label          text not null,
  duration_days  integer not null check (duration_days > 0),
  price          integer not null default 0 check (price >= 0),
  active         boolean not null default true,
  updated_at     timestamptz
);
insert into public.subscription_plans (plan, label, duration_days) values ('weekly', 'Weekly', 7), ('monthly', 'Monthly', 30)
  on conflict (plan) do nothing;

create table if not exists public.cart_items (
  customer_id  uuid not null references public.customers(id) on delete cascade,
  service_id   text not null references public.services(id) on delete cascade,
  quantity     integer not null check (quantity between 1 and 20),
  added_at     timestamptz not null default now(),
  primary key (customer_id, service_id)
);

create table if not exists public.orders (
  order_id         text primary key,
  customer_id      uuid not null references public.customers(id),
  status           text not null default 'Pending Payment'
                   check (status in ('Pending Payment', 'Confirmed', 'In Progress', 'Completed', 'Cancelled')),
  payment_status   text not null default 'Unpaid' check (payment_status in ('Unpaid', 'Paid')),
  subtotal         integer not null,
  convenience_fee  integer not null default 0,
  total            integer not null,
  contact_name     text not null,
  mobile           text not null,
  location         text not null,
  notes            text not null default '',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz
);
create index if not exists orders_customer_idx on public.orders (customer_id, created_at desc);
create index if not exists orders_created_idx on public.orders (created_at desc);

-- Name and price are copied here when the order is placed, so later price changes never alter old orders.
create table if not exists public.order_items (
  id            uuid primary key default gen_random_uuid(),
  order_id      text not null references public.orders(order_id) on delete cascade,
  service_id    text not null,
  service_name  text not null,
  unit_price    integer not null,
  quantity      integer not null check (quantity > 0)
);
create index if not exists order_items_order_idx on public.order_items (order_id);

create table if not exists public.subscriptions (
  id             uuid primary key default gen_random_uuid(),
  customer_id    uuid not null references public.customers(id),
  plan           text not null check (plan in ('weekly', 'monthly')),
  label          text not null,
  price          integer not null,
  duration_days  integer not null,
  status         text not null default 'Pending' check (status in ('Pending', 'Active', 'Cancelled', 'Rejected')),
  payment_status text not null default 'Unpaid' check (payment_status in ('Unpaid', 'Paid')),
  start_date     timestamptz,                       -- set when an admin verifies the payment
  expiry_date    timestamptz,                       -- an Active subscription past this date is shown as Expired
  created_at     timestamptz not null default now()
);
create index if not exists subscriptions_customer_idx on public.subscriptions (customer_id, created_at desc);

-- One row per payment attempt for an order or a subscription. Only an admin can set status = 'Verified'.
create table if not exists public.payments (
  id               uuid primary key default gen_random_uuid(),
  kind             text not null check (kind in ('order', 'subscription')),
  order_id         text references public.orders(order_id) on delete cascade,
  subscription_id  uuid references public.subscriptions(id) on delete cascade,
  customer_id      uuid not null references public.customers(id),
  amount           integer not null,
  method           text not null default 'UPI_QR',
  status           text not null default 'Awaiting Payment'
                   check (status in ('Awaiting Payment', 'Pending Verification', 'Verified', 'Rejected')),
  utr              text,                            -- the UPI reference number the customer typed in
  claimed_at       timestamptz,                     -- when the customer pressed "I have paid"
  verified_by      text,
  verified_at      timestamptz,
  admin_note       text not null default '',
  created_at       timestamptz not null default now(),
  check ((kind = 'order' and order_id is not null and subscription_id is null) or (kind = 'subscription' and subscription_id is not null and order_id is null))
);
create index if not exists payments_status_idx on public.payments (status, created_at desc);
-- The same UPI reference can not back two payments at once.
create unique index if not exists payments_utr_unique on public.payments (utr) where utr is not null and status in ('Pending Verification', 'Verified');

-- One row: who gets the money and the QR picture shown at checkout (uploaded by an admin, Admin > Payment settings).
create table if not exists public.payment_settings (
  id          integer primary key check (id = 1),
  payee_name  text not null default '',
  upi_id      text not null default '',
  qr_mime     text,
  qr_data     bytea,
  updated_at  timestamptz,
  updated_by  text
);
insert into public.payment_settings (id) values (1) on conflict (id) do nothing;

-- ============ Privacy: nobody can read these tables with the public keys ============
-- Row Level Security on, and no policies: the public (anon) and logged-in-user keys see nothing.
-- Only your server (its database connection, or the secret service key) can read and write.
-- ============ Customer password reset links (forgot password) ============
create table if not exists public.customer_reset_tokens (
  token_hash  text primary key,
  customer_id uuid not null references public.customers(id) on delete cascade,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  used_at     timestamptz
);
create index if not exists customer_reset_tokens_customer_idx on public.customer_reset_tokens (customer_id);


do $$
declare t text;
begin
  foreach t in array array['bookings','booking_notes','admin_users','admin_sessions','admin_reset_tokens','admin_audit','notifications','wa_conversations','wa_messages','admin_files','admin_file_blobs','customers','customer_sessions','customer_reset_tokens','app_meta','services','subscription_plans','cart_items','orders','order_items','subscriptions','payments','payment_settings']
  loop
    execute format('alter table public.%I enable row level security', t);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on public.%I from anon', t);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on public.%I from authenticated', t);
    end if;
  end loop;
end $$;
