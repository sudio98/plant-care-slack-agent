# Plant Care Slack Agent

An AI-assisted plant care agent for Slack: watering/soil-check reminders, health triage, and
persistent care history for the office's 9 plants. See [docs/DESIGN.md](docs/DESIGN.md) for the
full product/technical design (PRD, data model, decision-engine spec, architecture diagrams).

The agent is **silent by default**. It only posts to Slack when a plant reaches a soil-check
window, is likely ready for watering, shows a wet-soil/overwatering warning, has an open health
concern, or has a scheduled follow-up due — never a daily summary, never "everything is fine".

## How it works, in one paragraph

A deterministic decision engine (`src/domain/decisionEngine.ts`) computes each plant's status from
its real watering/soil/health history — never from elapsed days alone. Reaching a soil-check window
prompts a question ("please check the soil"), not a watering instruction; only an explicit soil
report can lead to a watering recommendation. Anthropic's API is used only to (a) propose a
photo-based plant identification (never auto-confirmed) and (b) turn an already-computed decision
into friendly Slack prose — it never makes the watering decision itself, and every code path has a
non-LLM fallback if it's unavailable.

## Previewing messages before any Slack setup

You can see exactly how every message type will render — no Slack app, no bot token, no
database — using [Slack's Block Kit Builder](https://app.slack.com/block-kit-builder):

```bash
npm run preview:blocks -- soilCheck        # or: wateringConfirmation, healthAssessment, followUpPrompt, plantsList
```

Copy the JSON output and paste it into the Block Kit Builder's editor pane to see the live preview.
Run `npm run preview:blocks` with no argument to print all five at once.

## Prerequisites

- Node.js 20+
- npm
- A Slack workspace where you can install an app
- An Anthropic API key
- SQLite (bundled, zero setup) for local dev, or PostgreSQL for production

## Local setup

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Configure environment**

   ```bash
   cp .env.example .env
   ```

   Fill in `SLACK_BOT_TOKEN`, `SLACK_SIGNING_SECRET`, `SLACK_APP_TOKEN`, and `ANTHROPIC_API_KEY`
   (see [Slack app setup](#slack-app-setup) below to get the Slack values). Leave `DATABASE_URL` as
   the default SQLite file for local dev.

3. **Create the database and generate the Prisma client**

   ```bash
   npm run prisma:generate
   npm run prisma:migrate -- --name init
   ```

4. **Seed the 9 office plants** (from `data/registry.json` and the `photo1.png`–`photo9.png`
   intake photos at the repo root — Phase 1 of this project's build)

   ```bash
   npm run prisma:seed
   ```

5. **Set the notification channel** once `#plants` exists in your workspace (see
   [data/registry.json](data/registry.json) — `global_settings.slack_channel` is intentionally left
   `null` until then):

   ```bash
   npx tsx -e "import('./src/config/settings').then(m => m.setAppSetting('slackNotificationChannel', 'C0123456789'))"
   ```

   (Replace `C0123456789` with `#plants`'s actual channel ID — right-click the channel → View
   channel details → copy the ID at the bottom.)

6. **Set at least one admin** (comma-separated Slack user IDs) in `.env`:

   ```
   PLANT_ADMIN_SLACK_IDS=U0123456789
   ```

7. **Run it**

   ```bash
   npm run dev
   ```

   With `SLACK_SOCKET_MODE=true` (the default), no public URL or tunnel is needed for Slack
   commands/events/interactivity. The photo server (for the seed photos' `image_url` Block Kit
   elements) does need a way for Slack to reach it — for local testing this means either accepting
   that seed-photo images won't render until you run behind a tunnel (ngrok, Cloudflare Tunnel,
   etc.) and set `PHOTO_PUBLIC_BASE_URL` accordingly, or simply ignoring missing seed-photo images
   during local development since every other feature works over Socket Mode without one.

8. **Test in Slack**: invite the bot to a private test channel and try `/plants`, `/plant Tropic
   Snow`, `/watered Tropic Snow 400ml`, `/soil Tropic Snow dry`, `/plant-doctor Tropic Snow yellow
   leaves`, and `@PlantAgent is the ZZ Plant ready for water?`.

## Slack app setup

1. Create the app at [api.slack.com/apps](https://api.slack.com/apps) → **From scratch** →
   workspace-scoped (not org-wide).
2. **OAuth & Permissions** → add these Bot Token Scopes (least-privilege — see DESIGN.md Section
   12 for why nothing broader is requested):
   - `commands`
   - `app_mentions:read`
   - `chat:write`
   - `files:read`
   - `users:read`

   Install to your workspace, then copy the **Bot User OAuth Token** into `SLACK_BOT_TOKEN`.
3. **Basic Information** → copy the **Signing Secret** into `SLACK_SIGNING_SECRET`.
4. **Socket Mode** → enable it, generate an app-level token with the `connections:write` scope,
   copy it into `SLACK_APP_TOKEN`. (Switch this off and use the HTTP Events API with a public
   Request URL instead for a production deployment behind a real domain — see
   [Deployment](#deployment).)
5. **Slash Commands** → add each of these, pointing at your Request URL (unused in Socket Mode —
   Slack routes them over the socket connection instead, so you can leave the URL field with any
   placeholder value when Socket Mode is on):
   `/plants`, `/plant`, `/watered`, `/soil`, `/snooze`, `/plant-note`, `/plant-doctor`,
   `/plant-photo`, `/plant-history`, `/plant-admin`.
6. **Interactivity & Shortcuts** → turn on interactivity (Request URL unused in Socket Mode).
7. **Event Subscriptions** → turn on, subscribe to the bot event `app_mention`.
8. Install the app to the workspace, then `/invite @PlantAgent` (or whatever you named it) into
   `#plants`.

## Running tests

```bash
npm test
```

Covers the 30 cases in `tests/` (see [Testing](#testing) below for the list).

## Deployment

1. Switch `prisma/schema.prisma`'s `datasource.provider` from `"sqlite"` to `"postgresql"` (the
   `url` already reads from `DATABASE_URL`, which is the only other thing that needs to change —
   the rest of the schema is provider-agnostic by design, see DESIGN.md Section 5).
2. Set `DATABASE_URL` to your Postgres connection string, `SLACK_SOCKET_MODE=false`, and deploy
   behind a real HTTPS domain; point Slack's Request URLs (Slash Commands, Interactivity, Event
   Subscriptions) at `https://your-domain/slack/events` (Bolt's default HTTP route).
3. Set `PHOTO_PUBLIC_BASE_URL` to `https://your-domain/photos` so seed-photo `image_url` blocks
   resolve.
4. Build and run with Docker:

   ```bash
   docker compose up --build
   ```

   This runs Postgres and the app together; the app's container entrypoint runs
   `prisma migrate deploy` before starting.

5. Run the seed script once against the deployed database (`npm run prisma:seed`, with
   `DATABASE_URL` pointed at production) to load the 9 plants.

## Project structure

```
plant/
├── data/registry.json          Phase 1 plant registry (source of truth for seeding)
├── docs/DESIGN.md               Phase 2 product & technical design
├── prisma/schema.prisma          Database schema (17 models, see DESIGN.md Section 5)
├── prisma/seed.ts                Seeds the 9 plants from data/registry.json
├── src/domain/                   Pure, DB-free decision engine — the single source of truth
│                                  for watering/inspection status (never overridden by the LLM)
├── src/services/                 Bridges Prisma <-> domain types; watering/soil/health/notification
│                                  business logic
├── src/llm/                      Anthropic integration: photo ID, health assessment, explanations —
│                                  each with schema validation and a non-LLM fallback
├── src/slack/                    Bolt app: commands, interactive actions, modals, app-mention
├── src/scheduler/                 Hourly evaluation tick, notification dedup, time-window gating
└── tests/                        Vitest suite covering the 30 cases in DESIGN.md/spec Section 19
```

## Example Slack messages

**Soil-check reminder** (sent only when the trigger fires, never on a fixed calendar):

```
🪴 Tropic Snow — Please check the soil today
Above the shoe case

This plant has reached its estimated soil-check window.

Check: Insert a finger or wooden stick 3–5 cm into the soil
• Water only if: The upper soil is dry
• Apply slowly and let excess water drain.
• Empty any standing water from the saucer or decorative pot.

Confidence: HIGH

[✅ Mark as watered] [🌱 Soil is still damp] [🏜️ Soil is dry] [⏰ Check again tomorrow] [⚠️ Something looks wrong]
```

**Watering confirmation** (after "Mark as watered" → modal submit):

```
✅ Watering recorded for Tropic Snow

Amount: 400 mL
Recorded by: Yeonsu
Recorded at: 7/26/2026, 12:03 PM
Next estimated soil check: 2026-08-02

No notification will be sent until the next care trigger.
```

**Health check** (from `/plant-doctor` or "⚠️ Something looks wrong"):

```
🩺 Massangeana — Health check
🟡 Severity: MODERATE · Confidence: MEDIUM

A few leaf tips show browning and curling. This is consistent with dry air or heater proximity,
but soil/watering history should be checked before assuming a cause.

A few questions to narrow this down:
• Is the soil dry, slightly damp, damp, or wet right now?
• Is this plant getting direct heater airflow at any point in the day?

Low-risk things to try now:
• Check current soil moisture before doing anything else.
• Increase humidity slightly (pebble tray or grouping plants) if air is very dry.

Avoid for now:
• Don't fertilize until a clear cause is identified.
• Don't reposition or repot as a first response.

[📅 Schedule follow-up] [🪪 View plant profile]
```

## Testing

`tests/` covers (see `docs/DESIGN.md` Section 19 mapping and inline test names for the full list):
silence when no plant needs attention; soil-check window reached; damp-soil rejection; dry-soil
watering guidance; cactus date-threshold-but-damp; recent watering suppression; missing
last-watering-date; unknown drainage; snooze; urgent-health-bypasses-snooze; prolonged wet soil;
duplicate-notification prevention; mL recording; "until drainage" recording; watering record
correction; yellow-leaf report; "is my plant dying?"; low-confidence photo ID; extra unmatched
photo; LLM failure; invalid LLM JSON; invalid Slack command input; unauthorized admin access;
timezone conversion; weekend suppression; single follow-up delivery; resolved case non-reopening;
admin identification correction; prompt-injection in image text; one failing plant job not
blocking others.

## Known MVP limitations

- Plant name matching in commands/mentions is substring-based, not full NLU — ambiguous or
  multi-word names occasionally need a more specific query.
- The seed photos (uploaded outside Slack) need either a public tunnel or a deployed HTTPS domain
  for their `image_url` Block Kit element to render; every other feature works locally over Socket
  Mode without one.
- No sensor integration ships in this MVP (the data model and decision engine accept
  `EnvironmentalReading` rows, but no hardware is wired up).
