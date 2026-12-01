# After Dark

An 18+ creator platform: adult creators set up profiles and post their own photos/videos, members follow and message them in real time, chat in a public lounge, and build private AI companion characters.

## Run it

```bash
cd after-dark
npm install
npm start            # http://localhost:3000
```

Optional: `ANTHROPIC_API_KEY=... npm start` turns on real AI replies for companions (otherwise they use canned offline replies).
Env vars: `PORT`, `DB_PATH` (SQLite file, default `after-dark.db`), `NODE_ENV=production` (secure cookies).

The **first account registered becomes the admin** and gets the Moderation page.

## Features

- **Age gate** on entry + date-of-birth check at signup (under-18s are rejected server-side)
- **Creator profiles** — display name, bio, tags, monthly price, follower counts
- **Photo/video posts** — JPG/PNG/GIF/WebP, MP4/WebM/MOV up to 200 MB; only logged-in members can view media
- **Real-time chat** — 1:1 direct messages and a public Lounge (Socket.io)
- **AI companions** — users design a character (name, appearance, personality, first message) and chat with it
- **Safety** — block, report users/messages/media, moderation queue (remove / ban / restore / dismiss). Media reported as possibly underage or non-consensual is auto-hidden until reviewed.

## Before going live

This is a working foundation, not a compliant production service. Adult platforms legally need:

- **Real age/ID verification** for members and creators (e.g. Yoti, Veriff, Persona) — a DOB field is not enough in many jurisdictions.
- **Creator identity + consent records** (e.g. 18 U.S.C. § 2257 in the US) for everyone appearing in uploaded media.
- **CSAM hash scanning** of uploads (e.g. PhotoDNA, Thorn Safer) and a reporting path to NCMEC.
- An **adult-friendly payment processor** (CCBill, Segpay, Verotel) if you charge subscriptions — prices are display-only right now.
- Terms of service, privacy policy, DMCA/takedown process, and human moderators.
