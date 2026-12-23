-- Local e2e accounts (loaded by `supabase db reset`, never pushed to the real project).
-- They have no password: tests sign in with the magic link from the local mailbox.
-- Auth cannot read null token columns, so those are empty strings.

with e2e_users (id, email) as (
  values
    ('e2e00000-0000-4000-8000-000000000001'::uuid, 'e2e-sync-mobile@example.com'),
    ('e2e00000-0000-4000-8000-000000000002'::uuid, 'e2e-sync-laptop@example.com'),
    ('e2e00000-0000-4000-8000-000000000003'::uuid, 'e2e-offline-mobile@example.com'),
    ('e2e00000-0000-4000-8000-000000000004'::uuid, 'e2e-offline-laptop@example.com')
),
new_users as (
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    confirmation_token, recovery_token, email_change_token_new, email_change_token_current,
    email_change, phone_change, phone_change_token, reauthentication_token,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  )
  select
    '00000000-0000-0000-0000-000000000000', id, 'authenticated', 'authenticated', email, '', now(),
    '', '', '', '',
    '', '', '', '',
    '{"provider": "email", "providers": ["email"]}', '{}', now(), now()
  from e2e_users
  returning id, email
)
insert into auth.identities (
  user_id, provider, provider_id, identity_data, created_at, updated_at
)
select
  id, 'email', id::text,
  jsonb_build_object('sub', id::text, 'email', email, 'email_verified', true, 'phone_verified', false),
  now(), now()
from new_users;
