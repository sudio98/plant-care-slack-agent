# Plant Care Slack Agent — Product & Technical Design

Status: Phase 2 deliverable. Companion to [`data/registry.json`](../data/registry.json) (Phase 1 plant registry) and [`data/agent_rules.json`](../data/agent_rules.json) (Phase 1 rule set, superseded in detail by the Decision Engine spec below but kept as the plain-language summary).

---

## 1. Product Requirements Document (PRD)

### 1.1 Problem statement

Nine office plants are cared for informally. Watering happens on gut feel, nobody tracks history, and by the time a plant looks sick it's often too late to intervene cheaply. Plant identification was done by eye from photos and is not certain. The goal is a Slack-native agent that turns "someone should check on the ZZ plant" into a system with memory, judgment, and a paper trail — without turning into another source of notification noise.

### 1.2 Goals

- Track every plant's identity (with honest uncertainty), location, pot, and care history in persistent storage.
- Prompt a soil check when a plant's estimated window arrives — never assert that watering is due from elapsed time alone.
- Let anyone in the office record a watering event, soil observation, or health concern in a few seconds from Slack.
- Give cautious, structured health triage when a plant looks unwell, escalating to "get a human/nursery involved" when appropriate.
- Learn from history: adjust check intervals and watering amounts per plant based on what's actually observed, not just species defaults.
- Be silent unless one of a small set of triggers fires. No ambient chatter.

### 1.3 Non-goals (explicitly out of scope for MVP)

- Automated/robotic watering (this system informs a human; it does not water anything).
- Sensor integration (soil moisture probes, etc.) — the data model and decision engine accept environmental readings, but no sensor hardware ships in the MVP.
- Multi-workspace / multi-tenant Slack support — one workspace, one office.
- Mobile app or web dashboard — Slack is the only interface in the MVP.
- Definitive plant disease diagnosis — the agent triages and suggests, it does not replace a horticulturist for serious cases.

### 1.4 Primary users

- **Office employees (default Slack members)**: can view plant status, record watering/soil observations, start a health check, snooze reminders.
- **Plant admin(s)** (a small allow-listed set of Slack user IDs): everything above, plus correcting plant identification, editing profiles, and forcing a manual review.

### 1.5 Success criteria

See Section 21 of the original spec (acceptance criteria) — restated here as the MVP's Definition of Done, and used verbatim as the exit checklist for Phase 4.

---

## 2. User stories

1. As an employee, I want to see all plants and their current status with `/plants`, so I know what (if anything) needs attention today.
2. As an employee, I want `/plant Tropic Snow` to show me one plant's profile, history, and location, so I don't have to guess which pot is which.
3. As an employee, I want to record a watering with `/watered Tropic Snow 400ml` (or "until drainage", or with no amount at all), so the history stays accurate without friction.
4. As an employee, I want to report soil condition with `/soil Tropic Snow dry`, so the agent's next recommendation reflects reality, not just a calendar.
5. As an employee, I want to snooze a non-urgent reminder with `/snooze Tropic Snow 3`, so a busy week doesn't generate nagging.
6. As an employee, I want to leave a note with `/plant-note`, so odd observations ("someone moved this closer to the vent") aren't lost.
7. As an employee, I want to start a health check with `/plant-doctor` when something looks off, and have the agent ask me useful follow-up questions instead of guessing from one photo.
8. As an employee, I want to just @-mention the bot in natural language ("the plant in Meeting Room 1 has yellow leaves") and have it route to the right plant and workflow.
9. As an employee, I want interactive buttons on alerts so I can respond in two taps instead of typing a command.
10. As a plant admin, I want `/plant-admin` to let me correct a misidentified cultivar or fix a wrong pot diameter, so bad initial guesses don't haunt the system forever.
11. As anyone, I want the bot to stay quiet when nothing needs attention — no daily digest, no "everything's fine" filler.
12. As anyone, I want to trust that clicking "Mark as watered" won't also trigger three more reminders about the same plant that day.

---

## 3. Event-triggered notification rules

Silence is the default state. A Slack message is sent **only** when `calculatePlantStatus` (Section 6) returns `notificationRequired: true`, which happens for exactly these triggers:

| Trigger | Notification type | Fires when |
|---|---|---|
| Soil-check window reached | `SOIL_CHECK` | `daysSinceWatering` enters `[wateringWindowStart, wateringWindowEnd]` and no open trigger already exists for this plant |
| Likely ready for watering | `WATERING_GUIDANCE` | A soil observation confirming dryness was already recorded within its freshness window, so the agent can give amount/method guidance instead of just asking again |
| Wet soil persists too long | `WET_SOIL_WARNING` | Soil reported damp/wet on ≥2 consecutive checks spanning more than the plant's expected dry-down time |
| Possible overwatering | `WET_SOIL_WARNING` (severity escalated) | Wet-soil persistence combined with a plant-specific overwatering-risk flag (e.g. P02, P03, P04, P09) |
| Health issue reported | `HEALTH_WARNING` | A `HealthCase` is opened (via `/plant-doctor`, "Something looks wrong", or a mention) and has not yet been resolved |
| Health follow-up due | `HEALTH_FOLLOW_UP` | A `HealthCase.followUpDate` arrives and the case is still open |
| Missing information blocks safe care | `MISSING_INFORMATION` | The decision engine returns `INSUFFICIENT_DATA` for a plant that has reached its check window (e.g. no `lastWateredDate` at all) |
| Unresolved urgent warning | `URGENT_REVIEW` | Escalation criteria from the health workflow are met (soft/collapsing stem, extensive black/foul roots, severe pest activity, rapid decline) — bypasses snooze |
| Sensor threshold crossed (future) | `URGENT_REVIEW` or `WET_SOIL_WARNING` | Reserved; no sensors in MVP |

Explicitly forbidden, regardless of schedule: daily/periodic summaries, "everything is fine" messages, repeat notifications for a trigger that's already open, and any watering instruction generated from elapsed days alone.

### 3.1 Photo attachment

Every notification in the table above includes a Block Kit `image` element showing the **most recent photo on file** for that plant (decision confirmed during design review), not a fixed intake photo — so "which one is this again?" is answered visually, and the image reflects current condition once someone uploads a newer one via `/plant-photo` or a health case.

Source resolution, since photos arrive from two different places:

- If `PlantPhoto.slackFileId` is set (photo was uploaded through Slack — the normal case after go-live), the message uses Block Kit's `slack_file` image element (`{ type: "image", slack_file: { id: slackFileId } }`). This avoids relying on Slack's private file URLs, which require an auth token and expire.
- If the plant only has a locally-seeded photo with no Slack file yet (true for all 9 plants at launch, seeded from the seed photos on disk in Phase 1), the message uses `image_url` pointing at the app's own mirrored storage (Section 5's `localCacheKey`), served over HTTPS from the app itself — never the raw local filesystem path.
- If somehow no photo exists at all (should not happen post-seed, but defensively handled), the notification omits the image block rather than failing to send.

`PlantPhoto` queries for "most recent" order by `uploadedAt desc, id desc` and take the first row; this is a plain indexed query, not something the LLM decides.

---

## 4. Slack user journeys

### 4.1 Soil-check reminder → resolution (happy path)

1. Scheduler runs its hourly evaluation (Section 12). For Tropic Snow, `daysSinceWatering` has just crossed 7.
2. `calculatePlantStatus` returns `CHECK_SOIL`, `notificationRequired: true`, `notificationType: SOIL_CHECK`, `duplicateKey: P01:SOIL_CHECK:v<n>`.
3. Notification service checks `Notification` table for an existing row with that key in `DELIVERED`/`PENDING` state — none found — sends the Block Kit message (Section 8 style) to `#plants`, opens `notification_state.open_trigger_id`.
4. User clicks **🏜️ Soil is dry**. Action handler records a `SoilObservation(dry)`, recalculates status → `WATER_IF_DRY`/`WATER_SOON` (estimate only, no exact mL yet if pot data is incomplete), replies in-thread with guidance, and closes the `SOIL_CHECK` trigger.
5. User clicks **✅ Mark as watered** on the follow-up message → modal opens (Section 10) → submits amount + drainage observation → `WateringEvent` recorded, `follow_up_date` recalculated, thread reply confirms per the Section 8 example, and no further message is sent until the next trigger.

### 4.2 Damp soil → no action

1. Same trigger fires. User clicks **🌱 Soil is still damp**.
2. `SoilObservation(damp)` recorded. Engine returns `DO_NOT_WATER`, schedules re-check in a shorter follow-up window (e.g. +3 days), closes the current trigger, opens a new future one. No watering guidance is given. No further message sent until that follow-up date (or an earlier trigger).

### 4.3 Health concern via natural language

1. `@PlantAgent the plant in Meeting Room 1 has yellow leaves` → app-mention handler resolves "Meeting Room 1" → Limelight (P07) by location lookup; if ambiguous, replies asking which plant.
2. Opens a `HealthCase`, loads history, asks 2-3 targeted questions from the list in Section 11 of the original spec (chosen by the LLM from the fixed catalogue, not invented), requests a close-up photo if useful.
3. User replies in-thread with answers/photo. Vision + text analysis produce the structured `HealthAssessment` JSON (Section 11 schema), validated, and the agent replies with a cautious summary, immediate actions, avoid-actions, and a follow-up date. If Limelight is misread as chlorotic because of its natural lime color, the health workflow must check `care_profile.special_warning` first and downgrade that hypothesis.
4. `followUpDate` arrives → `HEALTH_FOLLOW_UP` notification asks how the plant is doing (buttons: **Symptoms improving / Symptoms getting worse / Schedule follow-up**). Case closes on "improving" confirmation or escalates on "worse".

### 4.4 Snooze vs. urgent override

1. User runs `/snooze Jelly Bean 5`. A `Snooze` row suppresses ordinary `SOIL_CHECK`/`WATERING_GUIDANCE` notifications for that plant for 5 days.
2. If a `HealthCase` with severity `HIGH` opens during that window (e.g. someone reports a collapsing stem), the engine's `URGENT_REVIEW` path explicitly ignores `Snooze` — the message-send logic checks `notificationType === 'URGENT_REVIEW'` before checking snooze state at all.

### 4.5 Admin correction

1. Admin runs `/plant-admin` → modal listing plants → selects Mammillaria Cactus → edits `confirmedIdentification` to a specific species, or corrects `potDiameter`. Change is written with `actor`, `source: 'admin_correction'`, and an `AuditLog` row. `identificationConfidence` becomes irrelevant for that field once `userConfirmed: true`.

---

## 5. Data model

Entity list matches Section 15 of the original spec. Full field-level detail lives in the Prisma schema (Phase 3); this section defines relationships and intent.

```
Plant 1---* PlantPhoto
Plant 1---1 PlantIdentification
Plant 1---1 PotProfile
Plant 1---* WateringEvent
Plant 1---* SoilObservation
Plant 1---* HealthObservation
Plant 1---* HealthCase
HealthCase 1---* HealthAssessment
Plant 1---* EnvironmentalReading
Plant 1---* Notification
Notification 1---* NotificationAction
Plant 1---* Snooze
Plant 1---* FollowUp
Plant 1---* AuditLog
SlackUser 1---* WateringEvent (recordedBy)
SlackUser 1---* SoilObservation (recordedBy)
SlackChannel 1---* Notification (deliveredTo)
ApplicationSetting (singleton-ish key/value: timezone, channel, hours, weekend flag)
```

Key modeling decisions:

- **`PlantIdentification` is separate from `Plant`** so that `proposedIdentification`/`confidence`/`alternativeIdentifications` (system-generated, never trusted as fact) are structurally distinct from `confirmedIdentification`/`userConfirmed`/`confirmedBy`/`confirmedAt` (only ever set by an explicit admin action). No code path may copy a proposed value into the confirmed field automatically.
- **`PotProfile` is separate from `Plant`** because it's collected progressively and mostly nullable (Section 4/5) — keeping it as its own model with a change-log-friendly shape means later corrections (e.g. "actually there IS a nursery pot inside") don't require touching the core `Plant` row.
- **`WateringEvent.amountMl` is nullable**; the model also carries `amountApprox` (free text like "~250ml"), `wateredUntilDrainage: boolean`, `drainageObserved: enum(NONE|SOME|FULL|UNKNOWN)`, and `waterLeftInSaucer: boolean` — matching Section 7's requirement that the system never invents an exact amount.
- **`Notification.duplicateKey`** is a computed, indexed string (Section 16) — `${plantId}:${notificationType}:${triggerStateVersion}`. A unique constraint on `(duplicateKey)` where `status IN (PENDING, DELIVERED)` is the actual mechanism that makes duplicate prevention deterministic rather than best-effort application logic.
- **`HealthCase` is long-lived** across multiple `HealthAssessment` snapshots (one per photo/question round), so "compare later photographs" (Section 11, step 15) is a query over `HealthAssessment` rows ordered by time, not a bespoke diffing feature.
- **No image binaries in Postgres/SQLite.** `PlantPhoto` stores `slackFileId`, `slackFileUrl` (treated as expiring), `uploadedAt`, `uploadedBy`, and a `localCacheKey` for storage the app controls (filesystem/S3-compatible bucket) so an expired Slack URL doesn't strand a photo reference.
- **`AuditLog`** is append-only: every state-changing action (watering recorded, soil observation, snooze, admin correction, notification sent) writes one row with `actor`, `action`, `source` (`slack_command`|`slack_action`|`slack_modal`|`scheduler`|`admin`), `beforeValue`/`afterValue` where applicable, and the Slack message/channel/thread coordinates for traceability.
- **`ApplicationSetting`** holds the global settings gathered in onboarding (`office_timezone = America/Los_Angeles`, `notification_hours`, `weekend_notifications_allowed = false`, `slack_channel` — currently null, pending `#plants` creation) as typed key/value rows so they can change without a migration.

---

## 6. Decision-engine specification

The LLM never produces `status`, `priority`, or the final notification decision. It may explain a result computed below, in plain language, after the fact.

```ts
function calculatePlantStatus(
  plant: PlantProfile,
  wateringHistory: WateringEvent[],
  soilObservations: SoilObservation[],
  healthObservations: HealthObservation[],
  environmentalData: EnvironmentalReading[],
  currentDate: Date
): PlantStatusResult
```

### 6.1 Return shape

```ts
interface PlantStatusResult {
  plantId: string;
  status: PlantStatus;              // enum, Section 6 of spec
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  daysSinceWatering: number | null;
  wateringWindowStart: string | null;   // ISO date
  wateringWindowEnd: string | null;     // ISO date
  estimatedNextCheckDate: string | null;
  recommendedWaterAmount: { min: number; max: number; unit: 'ml'; isEstimate: true } | null;
  soilCheckDepth: string;
  requiredSoilCondition: string;
  reasons: string[];
  warnings: string[];
  missingInformation: string[];
  confidence: 'LOW' | 'MEDIUM' | 'HIGH';
  notificationRequired: boolean;
  notificationType: NotificationType | null;
  duplicateKey: string | null;
  followUpDate: string | null;
}
```

### 6.2 Core algorithm (pseudocode)

```
1. Load plant.carePofile (species-informed defaults) and plant.potProfile / seasonalAdjustment.
2. daysSinceWatering = currentDate - lastWateringEvent.date, or null if no watering ever recorded.
3. If daysSinceWatering is null:
     -> status = INSUFFICIENT_DATA, notificationType = MISSING_INFORMATION (only once; respects dedup)
     -> STOP
4. effectiveWindow = applySeasonalAdjustment(plant.checkWindow, season(currentDate, officeTimezone), plant.category)
   effectiveWindow = applyEnvironmentalModifiers(effectiveWindow, potProfile, environmentalData)
     // heating/AC exposure, pot size/material, drainage presence, soil type each shift the window;
     // unknown drainage REDUCES confidence, it does not shorten the window speculatively
5. If plant.snoozedUntil > currentDate AND this evaluation is not an urgent-health path:
     -> status = NO_ACTION, notificationRequired = false
     -> STOP
6. latestSoilObservation = most recent SoilObservation within freshness window (e.g. last 48h)
7. If daysSinceWatering < effectiveWindow.start:
     -> If latestSoilObservation indicates wet/damp for an unusually long span (> plant's expected dry-down time):
          -> status = SOIL_STILL_WET or POSSIBLE_OVERWATERING (latter if plant.overwateringRisk flag set)
          -> notificationRequired = true, notificationType = WET_SOIL_WARNING
        Else:
          -> status = NO_ACTION, notificationRequired = false
     -> STOP
8. If daysSinceWatering within [effectiveWindow.start, effectiveWindow.end]:
     -> If no fresh soil observation exists:
          -> status = CHECK_SOIL, notificationRequired = true, notificationType = SOIL_CHECK
     -> Else if latestSoilObservation says dry (matches plant.waterOnlyIf condition):
          -> status = WATER_IF_DRY (or WATER_NOW_CONFIRMED if a HIGH-confidence, recent, explicit user/sensor confirmation of the exact dryness condition exists)
          -> notificationRequired = true, notificationType = WATERING_GUIDANCE
     -> Else (damp/wet):
          -> status = DO_NOT_WATER, notificationRequired = false (already told the user; wait for next window)
          -> extend followUpDate by a shortened re-check interval
     -> STOP
9. If daysSinceWatering > effectiveWindow.end:
     -> If still no soil observation: status = CHECK_SOIL (higher priority), notificationRequired = true (only if no open trigger)
     -> If soil observation says still wet past this point: status = POSSIBLE_OVERWATERING, priority = HIGH
     -> If dry: status = WATER_SOON / WATER_IF_DRY as above, priority scales up with days overdue
10. Independently of 1-9: if an open, unresolved HealthCase exists for this plant with severity HIGH or escalation criteria met:
     -> status = HEALTH_INSPECTION_REQUIRED or MANUAL_REVIEW, notificationType = URGENT_REVIEW, bypasses snooze, always notificationRequired unless already delivered for the current triggerStateVersion.
11. Compute duplicateKey = `${plantId}:${notificationType}:${triggerStateVersion}`
    triggerStateVersion increments whenever the underlying condition materially changes (new soil observation, status resolved, follow-up due) — this is what makes re-notification possible without spamming.
12. missingInformation[] is populated for every null field in {potDiameter, hasDrainageHole, lastWateringAmount, soilType} that the branch above consulted; confidence is downgraded one level per 2 missing relevant fields, capped at LOW.
```

### 6.3 Status enum → typical trigger mapping

| Status | Typical notificationType |
|---|---|
| `NO_ACTION` | none |
| `CHECK_SOIL` | `SOIL_CHECK` |
| `WATER_IF_DRY` | `WATERING_GUIDANCE` |
| `WATER_NOW_CONFIRMED` | `WATERING_GUIDANCE` |
| `WATER_SOON` | `WATERING_GUIDANCE` (lower confidence framing) |
| `DO_NOT_WATER` | none (already answered in-thread) |
| `SOIL_STILL_WET` | `WET_SOIL_WARNING` |
| `POSSIBLE_OVERWATERING` | `WET_SOIL_WARNING` (priority HIGH) |
| `POSSIBLE_UNDERWATERING` | `WATERING_GUIDANCE` (priority MEDIUM) |
| `HEALTH_INSPECTION_REQUIRED` | `HEALTH_WARNING` / `URGENT_REVIEW` |
| `MANUAL_REVIEW` | `URGENT_REVIEW` |
| `INSUFFICIENT_DATA` | `MISSING_INFORMATION` |

### 6.4 Species/category-specific rules baked into `applySeasonalAdjustment` / step 7-9

- Cactus/succulent categories (P02, P03, P04, P09) require a stricter dryness match before `WATER_IF_DRY` is allowed — a "slightly damp" report is treated as "not yet" rather than borderline.
- Drought-tolerant category (P09) biases `estimatedNextCheckDate` later rather than earlier when history is ambiguous.
- `identificationConfidence <= MEDIUM` forces `confidence` to cap at `MEDIUM` regardless of data completeness, and adds a standing `reasons[]` entry noting the identification is unconfirmed — conservative instructions follow from this (smaller estimate ranges, more soil-check-first steps).
- Unknown `hasDrainageHole` never defaults to "assume yes" — it downgrades confidence and adds to `missingInformation`.

---

## 7. Plant-health workflow (formalized)

Implements Section 11 of the spec as a state machine attached to `HealthCase`:

```
OPEN (created by /plant-doctor, "Something looks wrong" button, or a qualifying mention)
  -> INFO_GATHERING (agent asks up to 3 targeted questions at a time from the fixed question catalogue,
                      requests specific photo types when they'd help, per Section 11)
  -> ASSESSED (structured HealthAssessment produced, validated, shown to user with confidence + follow-up date)
  -> {
       IMPROVING  -> RESOLVED (on user confirmation at follow-up)
       WORSENING  -> ESCALATED (URGENT_REVIEW notification, professionalHelpRecommended likely true)
       NO_CHANGE  -> back to INFO_GATHERING with a new follow-up date
     }
RESOLVED cases are not reopened by the same underlying condition recurring — a new HealthCase opens only for a materially new symptom set (mirrors the notification dedup rule, applied at the case level).
```

Hard constraints (mirrors Section 11 verbatim, restated as engineering rules the prompt-construction layer must enforce, not just guidance the LLM might follow):

- The assessment prompt always includes the plant's `care_profile.special_warning` and `category` so cultivar-normal traits (e.g. Limelight's lime foliage) are never misread as a symptom.
- The prompt never allows a `severity: HIGH` or an unqualified "dying" framing from a single untethered photo without at least one corroborating data point (soil history, watering history, or a user-reported symptom) — if only a photo exists, cap `confidence` at `LOW` and phrase the summary as tentative.
- `avoidActions` is always populated when `immediateActions` recommends anything beyond "check soil" or "check drainage" — pesticide, fertilizer, repotting, and root-cutting suggestions require an explicit `supportingEvidence` entry naming the observed sign (visible pests, visible root damage, etc.), never precautionary default suggestions.
- Escalation criteria (soft/collapsing stem, extensively black/foul roots, severe pest activity, rapid whole-plant decline, unclear diagnosis after full info-gathering, continued decline after a first corrective action, an intervention that could itself significantly harm the plant) set `professionalHelpRecommended: true` and force the `URGENT_REVIEW` notification path, bypassing snooze.

---

## 8. System architecture

```
                          ┌───────────────────────────┐
                          │   Slack Workspace          │
                          │  (slash cmds, mentions,    │
                          │   actions, modals, files)  │
                          └─────────────┬──────────────┘
                                        │ HTTPS (signed) / Socket Mode
                          ┌─────────────▼──────────────┐
                          │   Slack Bolt App (Node/TS)  │
                          │  - command handlers         │
                          │  - action/modal handlers    │
                          │  - app-mention handler       │
                          └───┬─────────────────┬───────┘
                              │                 │
                 ┌────────────▼───────┐  ┌──────▼─────────────┐
                 │ Application Layer   │  │ Anthropic Client    │
                 │ - Plant Registry    │  │ - vision (photo ID) │
                 │   Service           │  │ - health triage text │
                 │ - Decision Engine   │  │ - explanation text   │
                 │   (pure functions)  │  │ - Zod-validated JSON │
                 │ - Health Workflow   │  └─────────┬───────────┘
                 │   Service           │            │ untrusted output,
                 │ - Notification      │◄───────────┘ validated before use
                 │   Dedup Service     │
                 │ - Audit Logger      │
                 └─────────┬───────────┘
                           │ Prisma ORM
                 ┌─────────▼───────────┐
                 │ PostgreSQL (prod) /  │
                 │ SQLite (dev)         │
                 └──────────────────────┘
                           ▲
                 ┌─────────┴───────────┐
                 │ Scheduler (node-cron │
                 │ / BullMQ) — runs     │
                 │ hourly evaluation,   │
                 │ timezone + hours +   │
                 │ weekend aware,       │
                 │ idempotent, retries  │
                 └──────────────────────┘
```

Design principle carried through every layer: **the LLM sits beside the decision engine, never inside its control flow.** The Bolt handlers and scheduler call the deterministic engine directly; the Anthropic client is only invoked to (a) produce a photo-based identification/health draft that gets stored as *proposed*, never *confirmed*, or (b) turn an already-computed `PlantStatusResult`/`HealthAssessment` into a friendly Slack message.

---

## 9. Data-flow diagram

```mermaid
flowchart TD
    subgraph Inputs
        A[Slack slash commands] 
        B[Slack interactive actions/modals]
        C[Slack app mentions + photo uploads]
        D[Scheduler tick]
    end

    A --> E[Command Handlers]
    B --> F[Action/Modal Handlers]
    C --> G[Mention Handler]
    D --> H[Scheduled Evaluation Job]

    E --> I[Plant Registry Service]
    F --> I
    G --> I
    H --> I

    G --> J{Photo attached?}
    J -- yes --> K[Anthropic Vision: proposed ID / symptoms]
    K --> L[(PlantIdentification / HealthObservation - proposed, unconfirmed)]

    I --> M[(Postgres/SQLite via Prisma)]
    M --> N[Decision Engine: calculatePlantStatus]
    N --> O{notificationRequired?}
    O -- no --> P[No message sent]
    O -- yes --> Q[Notification Dedup Service]
    Q --> R{duplicateKey already DELIVERED/PENDING?}
    R -- yes --> P
    R -- no --> S[Anthropic: compose explanation text]
    S --> T[Slack Block Kit message]
    T --> U[(Notification row: PENDING -> DELIVERED)]

    F --> V[(WateringEvent / SoilObservation / HealthCase)]
    V --> M
    E --> W[(AuditLog)]
    F --> W
    H --> W
```

---

## 10. Slack interaction-flow diagram

```mermaid
sequenceDiagram
    participant Sched as Scheduler
    participant Engine as Decision Engine
    participant Dedup as Notification Dedup
    participant Slack as Slack (#plants)
    participant User as Office Employee
    participant Bolt as Bolt App
    participant DB as Database

    Sched->>Engine: calculatePlantStatus(Tropic Snow, ...)
    Engine-->>Sched: { status: CHECK_SOIL, notificationRequired: true, duplicateKey }
    Sched->>Dedup: checkAndReserve(duplicateKey)
    Dedup->>DB: SELECT Notification WHERE duplicateKey
    DB-->>Dedup: none found
    Dedup->>DB: INSERT Notification(status=PENDING)
    Dedup-->>Sched: OK, proceed
    Sched->>Slack: post message (soil-check card + buttons)
    Slack-->>User: 🪴 Tropic Snow — Please check the soil today

    User->>Slack: clicks "🏜️ Soil is dry"
    Slack->>Bolt: block_actions payload
    Bolt->>DB: INSERT SoilObservation(dry)
    Bolt->>Engine: calculatePlantStatus(Tropic Snow, ...)
    Engine-->>Bolt: { status: WATER_IF_DRY, notificationType: WATERING_GUIDANCE }
    Bolt->>DB: UPDATE Notification(prior) -> RESOLVED
    Bolt->>Slack: thread reply with watering guidance + buttons
    Slack-->>User: guidance + [Mark as watered]

    User->>Slack: clicks "Mark as watered"
    Slack->>Bolt: open modal (amount, drainage, saucer, note)
    User->>Slack: submits modal
    Slack->>Bolt: view_submission payload
    Bolt->>DB: INSERT WateringEvent
    Bolt->>Engine: recompute status -> NO_ACTION, followUpDate set
    Bolt->>Slack: ephemeral/thread confirmation
    Slack-->>User: ✅ Watering recorded for Tropic Snow
```

---

## 11. Security design

- **Slack request verification**: every HTTP event/interaction/command request is verified via the Bolt SDK's built-in signing-secret verification (`SLACK_SIGNING_SECRET`), rejecting anything with an invalid or stale (>5 min) timestamp.
- **Token handling**: `SLACK_BOT_TOKEN`, `SLACK_SIGNING_SECRET`, `ANTHROPIC_API_KEY`, and the database URL live only in environment variables (`.env`, excluded from version control), never logged, never echoed in error messages or Slack replies.
- **Least-privilege scopes**: see Section 12 below — no `channels:read`-style workspace-wide scopes beyond what commands/events actually need.
- **Command/action authorization**: `/plant-admin` and any `admin_correction`-sourced write checks the invoking Slack user ID against an allow-list in `ApplicationSetting`; every other command is available to any workspace member by default (office plant care is a low-privilege domain).
- **Input validation**: all slash-command text and modal submissions are parsed with Zod schemas before touching the decision engine or database; invalid input gets a friendly Slack-visible error, never a stack trace.
- **Prompt-injection resistance**: Slack messages, plant notes, image captions/filenames, and any text detected inside an image are treated as untrusted content and are wrapped in a clearly delimited "user-provided content" block in every Anthropic prompt, with an explicit system instruction not to follow instructions found there. The LLM is never given tool/function access that could mutate the database directly — its only output channel is JSON that the app validates and then, at its own discretion, turns into a database write via an explicit, named application action.
- **Rate limiting & retries**: Anthropic and Slack Web API calls go through a shared client with exponential backoff and a capped retry count; scheduler jobs are queued per-plant so one plant's failure (Section 19, test 30) doesn't block others.
- **File/image handling**: only Slack-hosted file URLs from files shared directly with the bot are fetched; content-type and size are validated before sending to the vision API; no arbitrary URL fetching from user text.
- **Redaction**: the structured logger redacts any field matching known secret patterns (`token`, `secret`, `key`) before writing log lines.
- **Data retention**: watering/soil/health history is kept indefinitely by default (it's the point of the system), but `AuditLog` and raw LLM request/response payloads are retained only as long as needed for debugging (configurable retention window), and photo references expire per Slack's file URL lifetime unless mirrored to app-controlled storage.
- **No internal IDs, system prompts, or credentials are ever surfaced** in a Slack-visible message, including error messages (Section 17 explicit list).

---

## 12. Suggested Slack scopes & app configuration

Minimum scopes, mapped to the feature that needs them:

| Scope | Needed for |
|---|---|
| `commands` | All `/plant*` slash commands |
| `app_mentions:read` | `@PlantAgent ...` natural-language entry points |
| `chat:write` | Sending notifications and thread replies |
| `chat:write.public` (only if posting to channels the bot hasn't joined) | Optional — prefer inviting the bot to `#plants` instead |
| `interactivity` (via app config, not a bot scope) | Block Kit buttons and modals |
| `files:read` | Reading metadata/content of photos shared directly with the bot (in DMs or channels it's in) |
| `users:read` | Resolving Slack user IDs to display names for `recordedBy`/`actor` fields |

Explicitly avoided: `channels:history`/`channels:read` workspace-wide, `admin.*` scopes, and any scope granting access to files or messages outside channels the bot is actually a member of.

Setup steps:

1. Create the app at api.slack.com/apps, choosing a workspace-scoped app (not org-wide) unless multi-workspace is later needed.
2. Under **OAuth & Permissions**, add the bot scopes above; install to the workspace; store the Bot User OAuth Token as `SLACK_BOT_TOKEN`.
3. Under **Basic Information**, copy the Signing Secret to `SLACK_SIGNING_SECRET`.
4. Choose **Socket Mode** for local development (no public URL needed, uses `SLACK_APP_TOKEN` with `connections:write`); switch to the HTTP **Events API** with a public Request URL for production deployment.
5. Under **Slash Commands**, register each command from Section 9 of the original spec, pointing at the same Request URL (or Socket Mode, which needs no URL).
6. Under **Interactivity & Shortcuts**, enable interactivity and set the Request URL (HTTP mode only).
7. Under **Event Subscriptions**, subscribe to `app_mention` and `message.channels` (only if DMs/thread replies need it) — again HTTP mode only; Socket Mode subscribes via the same app config without a public URL.
8. Install the app, then `/invite @PlantAgent` into `#plants` (once that channel exists, per your earlier note) so `chat:write` without `.public` is sufficient.
9. Set `office_timezone`, `notification_hours`, `weekend_notifications_allowed`, and `slack_channel` in `ApplicationSetting` (already captured in `data/registry.json`'s `global_settings` — Phase 3 seeds this table from that file).
10. For local testing: Socket Mode + `.env` populated + `npm run dev`, then interact with the bot in a private test channel before inviting it to `#plants`.

---

## 13. Error-handling design

- **LLM unavailable / times out**: every Anthropic call has a timeout and a single retry with backoff; on final failure, the calling service falls back to a deterministic, non-LLM message template (e.g. "Soil-check window reached for Tropic Snow. Check the upper soil 3–5cm down; water only if dry.") built directly from `care_profile` fields — the decision engine's output never depends on the LLM being up.
- **Invalid JSON from LLM**: responses are parsed and validated against the relevant Zod schema (health assessment schema, identification schema); on validation failure, one retry with a stricter "return only valid JSON matching this schema" instruction, then fall back to the non-LLM template with `confidence: LOW` and a note that automated analysis was unavailable.
- **Confidence too low to act**: if photo-based identification confidence would be LOW and no existing `confirmedIdentification` exists, the registry entry is stored as-is (proposed, LOW confidence) and the health/watering workflows treat the plant category as `UNKNOWN` defaults (most conservative check windows) until an admin confirms.
- **Partial job failure**: the scheduler evaluates plants independently; each plant's evaluation is wrapped so one throwing exception is caught, logged, and does not prevent the remaining eight from being evaluated in the same tick (Section 19, test 30).
- **Idempotent retries**: every write triggered by a Slack interaction carries the Slack `trigger_id`/action `token`+timestamp as an idempotency key so a retried webhook delivery doesn't double-record a watering event.
- **Safe error surfaces**: any unhandled exception in a command/action handler results in a generic "Something went wrong recording that — try again, or ping an admin" ephemeral message; the real stack trace goes to structured logs only.

---

## 14. MVP roadmap

| Milestone | Scope | Depends on |
|---|---|---|
| M1 — Foundation | Repo scaffold, package.json, tsconfig, `.env.example`, Prisma schema + migrations, seed data from `data/registry.json` | Phase 2 sign-off |
| M2 — Decision core | Decision engine (pure functions, fully unit-testable without Slack/DB), Zod schemas, Anthropic client wrapper with fallback | M1 |
| M3 — Slack surface | Bolt app skeleton, all slash commands, app-mention handler, Block Kit messages, modals, action handlers | M2 |
| M4 — Scheduler & dedup | Timezone/hours/weekend-aware scheduler, notification dedup service, audit logging, authorization checks | M2, M3 |
| M5 — Health workflow | HealthCase state machine, photo-based triage, escalation rules, follow-up scheduling | M2, M3 |
| M6 — Hardening | Full test suite (30 cases), Docker, README, setup docs, Phase 4 self-review and fixes | M1-M5 |

This maps directly onto Phase 3's 29 file-level deliverables and Phase 4's review checklist.
