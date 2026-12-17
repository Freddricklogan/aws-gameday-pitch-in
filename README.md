# Spring 2027 AWS GameDay Pitch-In

A small web app where colleagues, alumni and partners can see what the **Spring 2027 AWS GameDay** student event (AWS and Terraform challenges; Friday, March 12, 2027, Illinois Tech) needs and pledge to help: cover a cost, bring an item, ship it, or offer something of their own.

**Stack:** static HTML/CSS/JS on Vercel · Supabase (Postgres + Row Level Security + Auth).

## Pages
| Path | What it does |
| --- | --- |
| `/` | Public needs list, live progress, pledge dialog, "offer something else" form, contributor wall, logistics |
| `/admin` | Organizer dashboard: all pledges with contact details, status updates, CSV export, items editor |

## Data and privacy
- `items` is public read; only admins can change it.
- `pledges` accepts public inserts only. Emails, phones, last names and notes are readable only by admins.
- The public wall reads through `public_pledges()`, which returns first name and organization (or "Anonymous").
- Admins are listed in the `admins` table (not exposed through the API).

## Setup
1. Run `supabase/schema.sql` in the Supabase SQL editor.
2. Put the project URL and anon (publishable) key in `config.js`.
3. Deploy the folder to Vercel (no build step).

The anon key is safe to publish; access is enforced by Row Level Security.
