-- Extensions used across the Filmx Supabase schema.
-- Run once — Supabase enables most of these by default but we assert them here.

create extension if not exists "uuid-ossp";
create extension if not exists "pgcrypto";
create extension if not exists "citext";
