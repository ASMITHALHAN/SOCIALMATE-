# SOCIALMATE — AI-Powered Personal Social & Life Companion Agent

**SOCIALMATE** is a full-stack personal AI agent designed to protect your focus while keeping your digital social life, promises, friendships, and learning habits on track.

Instead of opening Instagram, WhatsApp, Snapchat, or LinkedIn for one notification and losing an hour to endless scrolling, SOCIALMATE analyzes incoming messages, extracts commitments and reminders, updates friend context, and drafts personalized replies in **English, Tamil, and Tanglish** — always requiring **human-in-the-loop approval** before anything is logged or sent.

---

## Table of Contents

1. [Core Capabilities](#core-capabilities)
2. [System Architecture](#system-architecture)
3. [Agent Execution Flow ("Handle it")](#agent-execution-flow-handle-it)
4. [Quota Protection & Offline Fallback Flow](#quota-protection--offline-fallback-flow)
5. [Agent Tool Registry](#agent-tool-registry)
6. [Database Schema (SQLite)](#database-schema-sqlite)
7. [API Reference](#api-reference)
8. [Project Structure](#project-structure)
9. [Tech Stack](#tech-stack)
10. [Getting Started](#getting-started)
11. [Safety, Privacy & Honesty Guardrails](#safety-privacy--honesty-guardrails)

---

## Core Capabilities

- **Unified AI Reply Assistant & True AI Agent**: Paste any incoming message (or type a natural goal/command like *"Remind me to call Amma at 7 PM"*, *"Who is Priya?"*, *"Reply to Priya in my style"*, or *"Prepare my tomorrow"*). The agent plans and executes local database tools via Gemini Function Calling, surfaces every step in an expandable **Agent Activity** log, and organizes results into Analysis, Reply Options, Tomorrow's Work, Reminders, and Friend Updates.
- **English, Tamil & Tanglish Personalized Replies**: Generates 4 tailored reply tones (**Short**, **Funny**, **Professional**, **Friendly**) matching the sender's language and your saved personal chatting style. Every reply supports **Edit**, **Copy**, and **Approve** — SOCIALMATE **never auto-sends**.
- **Smart Message Intelligence**: Categorizes incoming messages (`urgent`, `important`, `casual`), detects whether a reply is needed, summarizes conversations, and automatically extracts promises/deadlines into Tasks & Personal Memory.
- **Friend Intelligence (Evidence-Only)**: Maintains structured profiles per contact (relationship circle, platform, communication style, discussed topics, notes, and history). Supports strictly evidence-backed Q&A — if information is missing, SOCIALMATE states *"I don't have enough information yet"* rather than fabricating details.
- **Proactive Mode (0 AI Quota)**: Runs locally on workspace open (and on demand) to highlight `OVERDUE` tasks/commitments, urgent unreplied messages, upcoming birthdays/deadlines with exact `in N days` counts, and open learning streaks.
- **Reels, Stories & Posts Intelligence**: Evaluates shared media to classify whether it is funny, educational, important, or casual, estimates time saved, and suggests emoji reactions, comments, and story replies.
- **Personal Memory, Tasks & Reminders & Learning Guardian**: Tracks promises, birthdays, errands, auto-scheduled prep/morning reminders, and daily streaks (LeetCode, Duolingo, GitHub, LinkedIn, College, Personal).
- **Local Calendar Date Engine**: Always derives "today" from the browser's local calendar (`new Date()` sent via `X-Client-Today`), flagging past dates as `OVERDUE` and computing exact `in N days` labels (`Today (in 0 days)`, `Tomorrow (in 1 day)`).

---

## System Architecture

### High-Level Architecture Diagram

```mermaid
flowchart TB
    subgraph Client["Frontend SPA (React 19 + Vite + Tailwind CSS v4)"]
        UI["Workspace Views\n(Home, AI Reply Assistant, Messages, Friends,\nMemory, Tasks, Daily Summary, Learning, Settings)"]
        DateUtil["Local Calendar Date Engine\n(src/lib/dateUtils.ts)\nX-Client-Today Header"]
        ApiClient["API Client & Selective Cache\n(src/lib/api.ts + localStorage)"]
        UI --> DateUtil --> ApiClient
    end

    subgraph Server["Backend Server (Express + TypeScript on Port 3000)"]
        Routes["REST & SSE Routes\n(server.ts)"]
        Agent["SOCIALMATE Agent Core\n(src/server/agent.ts)"]
        AIService["AI Service & Quota Guard\n(src/server/aiService.ts)"]
        AIFeatures["Feature AI Pipelines\n(src/server/ai.ts)"]
        Offline["Offline Rule-Based Engine\n(src/server/offlineEngine.ts)"]
        DBLayer["SQLite Data Access Layer\n(src/server/db.ts)"]
    end

    subgraph External["External AI & Local Storage"]
        Gemini["Google Gemini API\n(@google/genai · Flash-class models)"]
        SQLite[("SQLite Database\nsocialmate.db (WAL mode)")]
    end

    ApiClient <-->|"HTTP JSON / SSE"| Routes
    Routes --> Agent
    Routes --> AIFeatures
    Routes --> DBLayer
    Agent --> AIService
    AIFeatures --> AIService
    AIService <-->|"Max 2 calls / goal"| Gemini
    Agent -->|"Auto-fallback on 429 / Offline"| Offline
    Agent -->|"Local Tool Execution (0 AI calls)"| DBLayer
    Offline --> DBLayer
    DBLayer <--> SQLite
```

### ASCII Architecture Overview

```text
+-------------------------------------------------------------------------+
|                    BROWSER (React 19 + Tailwind CSS)                    |
|  Home | AI Reply Assistant | Messages | Friends | Memory | Tasks | ...  |
|  - Sends browser local date via `X-Client-Today` header                 |
|  - Syncs snapshot to localStorage & caches identical incoming chats     |
+------------------------------------+------------------------------------+
                                     | HTTP / JSON / SSE (/api/*)
                                     v
+-------------------------------------------------------------------------+
|                  EXPRESS SERVER (server.ts · Port 3000)                 |
|  - Input validation & sanitization                                      |
|  - Serves Vite dev middleware (dev) or static dist/ bundle (prod)       |
+-----------------+----------------------------------+--------------------+
                  |                                  |
                  v                                  v
+----------------------------------+  +-----------------------------------+
|  SOCIALMATE AGENT (agent.ts)     |  |  SPECIALIZED AI (ai.ts)           |
|  - 3-Way Intent Router           |  |  - Incoming Message Analyzer      |
|  - Gemini Function Calling       |  |  - Personalized Reply Generator   |
|  - Local Tool Execution (0 AI)   |  |  - Friend Evidence Q&A            |
|  - Proactive Check (0 AI)        |  |  - Reels/Stories/Posts Analyzer   |
|  - 429 Auto-Fallback -> Offline  |  |  - Daily Social Report            |
+--------+----------------+--------+  +-----------------+-----------------+
         |                |                             |
         | (<= 2 calls)   | (429 / Offline)             |
         v                v                             v
+----------------+  +--------------------+    +---------------------------+
| Google Gemini  |  | Offline Rule Engine|    | SQLite Database (db.ts)   |
| (aiService.ts) |  | (offlineEngine.ts) |--->| socialmate.db (WAL mode)  |
| Flash-Lite /   |  | EN / TA / Tanglish |    | 7 relational tables       |
| Gemini 4 Flash |  | keyword & date NLP |    | (foreign_keys = ON)       |
+----------------+  +--------------------+    +---------------------------+
```

---

## Agent Execution Flow ("Handle it")

Every submission to `POST /api/agent/handle` follows a strict **at-most-2-Gemini-calls** architecture where planning and synthesis use Gemini while all database mutations and lookups execute deterministically in local code (0 AI calls).

```mermaid
flowchart TD
    Start(["User submits text + optional Friend + Platform"]) --> OfflineCheck{"Offline Mode enabled\nor Missing API Key?"}
    OfflineCheck -- Yes --> OfflineEngine["Run Local Rule-Based Engine\n(offlineEngine.ts · 0 Gemini calls)"]
    OfflineCheck -- No --> IntentRouter{"3-Way Intent Classifier\n(dateUtils.ts)"}

    IntentRouter -- "1. Reply Directive\n('Reply to Priya in my style')" --> LookupMsg["Local DB Lookup (0 AI)\nFind friend & latest incoming msg"]
    LookupMsg --> MsgFound{"Stored message\nfound?"}
    MsgFound -- No --> HonestReply["Return honest response:\n'I don't have enough information yet'"]
    MsgFound -- Yes --> ReplyCall["Gemini Call #1 (JSON Schema)\nDraft 4 personalized replies"]
    ReplyCall --> HumanGate

    IntentRouter -- "2. General Goal / Command / Q&A\n('Remind me...', 'Who is Priya?',\n'Prepare my tomorrow')" --> GoalCall1["Gemini Call #1 (Function Calling)\nPick local tools: save_task, set_reminder,\nsave_memory, update_friend_profile,\nsearch_memory, get_pending_tasks"]
    GoalCall1 --> GoalTools["Local Tool Executor (0 AI calls)\nRun selected tools on SQLite\n& collect exact evidence records"]
    GoalTools --> GoalCall2["Gemini Call #2\nSynthesize concise, strictly\nevidence-backed briefing"]
    GoalCall2 --> ResultSheet

    IntentRouter -- "3. Incoming Friend Chat\n(Pasted message or 'Priya sent: ...')" --> SenderExtract["Auto-detect Sender Name\n& clean message body"]
    SenderExtract --> ChatCall1["Gemini Call #1 (Function Calling)\nPlan save_task, set_reminder,\nsave_memory, update_friend_profile"]
    ChatCall1 --> ChatTools["Local Tool Executor (0 AI calls)\nSave message, tasks, memories,\nauto-reminders & friend updates"]
    ChatTools --> ChatCall2["Gemini Call #2 (JSON Schema)\nPriority, mood, summary, language\n+ 4 tone-matched reply drafts"]
    ChatCall2 --> HumanGate

    HumanGate{"Human-in-the-Loop Gate\n(Never auto-sends)"}
    HumanGate --> EditCopy["User can Edit or Copy any draft"]
    HumanGate --> Approve["User clicks Approve ->\nPOST /api/agent/approve-reply\n(Logs outgoing reply & marks replied)"]

    OfflineEngine --> ResultSheet
    HonestReply --> ResultSheet
    ResultSheet(["Render Unified Results Sheet +\nExpandable Agent Activity Log"])
```

### Step-by-Step Lifecycle

1. **Client Preparation (`src/components/ReplyAssistantView.tsx` & `src/lib/api.ts`)**
   - Automatically clears the Friend field when a general goal or quick chip is entered.
   - Attaches `X-Client-Today` (`YYYY-MM-DD`) derived from the user's browser clock.
   - Checks `localStorage` cache **only** for identical incoming-chat pastes (dynamic goals, reminders, and schedule queries always bypass the cache so results reflect the latest database state).
2. **Intent Classification (`src/lib/dateUtils.ts`)**
   - **`Reply Directive`**: e.g., *"Reply to Priya in my style"*, *"Draft a reply to Amma"*.
   - **`General Goal / Command / Q&A`**: e.g., *"Remind me to call Amma at 7 PM"*, *"Add a task to submit DBMS lab"*, *"Who is Priya and what did we discuss?"*, *"What am I forgetting?"*, *"Prepare my tomorrow"*.
   - **`Incoming Friend Chat`**: Pasted messages (with automatic sender extraction for formats like `"Priya sent: ..."` or `"Ravi: ..."` so junk `"Friend"` contacts are avoided).
3. **Call 1 — Planning / Tool Selection (`src/server/agent.ts`)**
   - Invokes Gemini with `LOCAL_AGENT_TOOLS` function declarations so the model decides which database actions to run in a single turn.
4. **Local Tool Execution (0 AI Calls)**
   - Executes every chosen tool directly against SQLite (`src/server/db.ts`), recording exact inputs, outputs, and millisecond timings into the visible `AgentStep[]` activity trace.
   - Applies a local completeness guard: if an urgent tomorrow task is saved without reminders, SOCIALMATE automatically schedules a prep reminder (`8:00 PM tonight`) and a morning reminder (`7:30 AM tomorrow`).
5. **Call 2 — Synthesis & Reply Drafting**
   - Produces either structured JSON (`priority`, `needsReply`, `summary`, `mood`, `language`, and 4 reply drafts) or a strictly evidence-backed briefing preserving exact `OVERDUE` and `in N days` date labels.
6. **Human-in-the-Loop Approval**
   - Reply drafts are **never** sent automatically. Users review, edit, copy, or click **Approve** (`POST /api/agent/approve-reply`) to log the reply and mark the incoming message as replied.

---

## Quota Protection & Offline Fallback Flow

SOCIALMATE is engineered to never break on free-tier API limits (`429 RESOURCE_EXHAUSTED`):

```mermaid
flowchart LR
    Req["Agent Request"] --> Guard{"Manual Offline Mode\nor No API Key?"}
    Guard -- Yes --> Local["Local Rule-Based Engine\n(src/server/offlineEngine.ts)"]
    Guard -- No --> Call["Gemini Flash-class Call\n(gemini-3.1-flash-lite default)"]
    Call -- "200 OK" --> Clear["Clear fallback flag\nStatus: AI online"]
    Call -- "429 / Quota / Network Error" --> Flag["Mark runtime fallback\nNotice: 'AI limit reached,\nswitching to offline mode'"] --> Local
    Local --> Out["Complete workflow locally:\nEN/TA/Tanglish detection,\ndate/time parsing, tasks,\nreminders & 4 template replies"]
```

- **Single Model Constant**: Managed centrally in `src/server/aiService.ts` (`gemini-3.1-flash-lite` default, switchable to `gemini-4-hydrogen` in Settings).
- **Zero-Quota Proactive Mode**: `POST /api/agent/proactive` inspects SQLite locally so opening the app never burns Gemini quota.
- **Selective Response Caching**: Identical incoming messages are served from `localStorage` cache (`0` Gemini calls) without overwriting live workspace state; cache automatically invalidates when replies are approved or demo data is reset.
- **Full Offline Parity**: `src/server/offlineEngine.ts` handles incoming chats, English/Tamil/Tanglish detection (`naalaiku`, `kondu varriya`, `macha`, Tamil Unicode), direct reminder/task commands, evidence-backed friend Q&A, reply directives, and schedule briefings.

---

## Agent Tool Registry

| Tool Name | Executed Where | AI Quota Cost | Purpose |
| :--- | :--- | :---: | :--- |
| `save_task` | Local SQLite (`db.ts`) | 0 | Saves an actionable task with title, `YYYY-MM-DD` due date, optional time, priority, and source. |
| `set_reminder` | Local SQLite (`db.ts`) | 0 | Schedules timed reminders (`is_reminder = 1`), e.g. `8:00 PM tonight` and `7:30 AM tomorrow`. |
| `save_memory` | Local SQLite (`db.ts`) | 0 | Records long-term commitments (`Promise`, `Birthday`, `Plan`, `Important Date`, `Friend Request`, `Note`). |
| `update_friend_profile` | Local SQLite (`db.ts`) | 0 | Creates or updates a contact's circle, style, topics, and factual notes using strictly observed evidence. |
| `search_memory` | Local SQLite (`db.ts`) | 0 | Searches friends, messages, memories, and tasks by keyword and/or contact name. |
| `get_pending_tasks` | Local SQLite (`db.ts`) | 0 | Computes `OVERDUE` tasks/commitments, upcoming items, unreplied messages, upcoming dates, and open learning habits using the client's local date. |
| `draft_replies` | Gemini Call #2 / Offline Engine | 0–1 | Generates 4 tone-matched reply drafts (`Short`, `Funny`, `Professional`, `Friendly`) awaiting user approval. |

---

## Database Schema (SQLite)

Persisted locally in `socialmate.db` using `better-sqlite3` with `WAL` journaling and `foreign_keys = ON`.

| Table | Key Columns | Purpose |
| :--- | :--- | :--- |
| `friends` | `id`, `name`, `handle`, `platform`, `circle`, `priority_score`, `avatar_url`, `communication_style`, `topics_json`, `notes`, `created_at` | Contact profiles & relationship intelligence |
| `messages` | `id`, `friend_id`, `platform`, `direction`, `content`, `timestamp`, `urgency`, `needs_reply`, `replied`, `language`, `ai_summary`, `suggested_action`, `detected_commitment` | Unified multi-platform incoming & approved outgoing messages |
| `memories` | `id`, `friend_id`, `category`, `title`, `details`, `due_date`, `status`, `source`, `created_at` | Personal Memory (promises, birthdays, plans, friend requests) |
| `tasks` | `id`, `friend_id`, `title`, `due_date`, `due_time`, `is_reminder`, `priority`, `completed`, `source`, `created_at` | Actionable tasks and timed auto-reminders |
| `media_items` | `id`, `friend_id`, `platform`, `media_type`, `title`, `caption`, `category`, `worth_watching`, `time_saved_minutes`, `suggested_emojis_json`, `suggested_comment`, `suggested_story_reply`, `ai_note`, `reviewed` | Reels, Stories, Posts & Notes analysis |
| `learning_habits` | `id`, `platform`, `title`, `daily_goal`, `streak_days`, `completed_today`, `deadline`, `notes`, `last_checked_at` | Learning Guardian daily streaks & deadlines |
| `settings` | `key`, `value` | User chatting style profile, preferred language, model selection, and offline mode toggle |

---

## API Reference

### Agent & Workspace Endpoints
- `GET /api/dashboard` — Returns full workspace snapshot (`friends`, `messages`, `memories`, `tasks`, `mediaItems`, `learningHabits`, `styleProfile`).
- `GET /api/ai/status` — Returns runtime AI mode (`online` / `offline`), active model, fallback reason, and available models.
- `POST /api/agent/handle` — Unified **"Handle it"** AI Agent endpoint (handles incoming chats, commands, Q&A, briefings, and reply directives).
- `POST /api/agent/run` — Server-Sent Events (SSE) streaming agent endpoint emitting `step`, `pending_action`, `final`, and `done` events.
- `POST /api/agent/proactive` — Runs local 0-quota proactive workspace check.
- `POST /api/agent/approve-reply` — Human-in-the-loop approval endpoint that logs an outgoing reply and marks the original message replied.
- `POST /api/demo/load` — Resets the workspace with realistic multi-platform demo data relative to the client's current date.

### Feature & CRUD Endpoints
- `GET /api/friends`, `POST /api/friends`, `PATCH /api/friends/:id` — Manage contacts and priority profiles.
- `POST /api/messages`, `POST /api/messages/:id/analyze`, `POST /api/messages/:id/reply` — Log, analyze, and reply to messages.
- `POST /api/ai/replies`, `POST /api/ai/friend-qa`, `POST /api/ai/daily-report` — Specialized AI reply drafting, evidence-only friend Q&A, and daily social summary report.
- `POST /api/media`, `PATCH /api/media/:id/toggle` — Analyze shared reels/stories/posts/notes and mark reviewed.
- `POST /api/memories`, `PATCH /api/memories/:id/toggle`, `DELETE /api/memories/:id` — Personal Memory CRUD.
- `POST /api/tasks`, `PATCH /api/tasks/:id/toggle`, `DELETE /api/tasks/:id` — Tasks & Reminders CRUD.
- `POST /api/learning`, `PATCH /api/learning/:id/toggle` — Learning Guardian CRUD & daily check-in.
- `PUT /api/settings/style` — Save chatting style, model preference, and offline mode toggle.

---

## Project Structure

```text
.
├── server.ts                          # Express API server + Vite dev middleware / static prod server (Port 3000)
├── index.html                         # SPA HTML entry point
├── metadata.json                      # App metadata & capabilities
├── package.json                       # Scripts & dependencies
├── tsconfig.json                      # TypeScript compiler configuration
├── vite.config.ts                     # Vite + React + Tailwind v4 configuration
├── .env.example                       # Environment variable template
└── src/
    ├── main.tsx                       # React root mount
    ├── App.tsx                        # Main application shell, navigation, dark mode & state management
    ├── index.css                      # Tailwind CSS v4 global theme
    ├── types/
    │   └── socialmate.ts              # Shared TypeScript interfaces for client & server
    ├── lib/
    │   ├── api.ts                     # Typed API client, X-Client-Today header & selective localStorage cache
    │   └── dateUtils.ts               # Local calendar date math, OVERDUE/in-N-days labels & 3-way intent router
    ├── components/
    │   ├── HomeDashboardView.tsx      # Focus overview, proactive briefing & quick actions
    │   ├── ReplyAssistantView.tsx     # Unified AI Agent composer, results sheet, reply approvals & activity log
    │   ├── MessagesView.tsx           # Multi-platform inbox with urgency & platform filters
    │   ├── FriendsView.tsx            # Friend profiles & evidence-backed Friend Intelligence Q&A
    │   ├── MemoryAndTasksViews.tsx    # Personal Memory & Tasks/Reminders management
    │   ├── SocialSummaryView.tsx      # Daily Social Report & Reels/Stories/Posts analyzer
    │   ├── LearningAndSettingsViews.tsx # Learning Guardian streaks & AI/Style Settings
    │   ├── LogMessageModal.tsx        # Modal to log & auto-analyze incoming messages
    │   └── Avatar.tsx                 # Contact avatar component
    └── server/
        ├── agent.ts                   # SOCIALMATE 2-call Gemini Function-Calling agent & proactive check
        ├── aiService.ts               # Gemini SDK client, Flash model config & 429 quota detection
        ├── ai.ts                      # Specialized AI analyzers (messages, media, friend Q&A, daily report)
        ├── offlineEngine.ts           # Deterministic EN/Tamil/Tanglish offline fallback engine
        └── db.ts                      # SQLite schema initialization, migrations, queries & demo seed
```

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons, Motion
- **Backend**: Node.js, Express 4, `tsx` (TypeScript runtime)
- **AI Engine**: `@google/genai` (Gemini Function Calling + Structured JSON Output using Flash-class models) + Local Offline Rule Engine
- **Database**: SQLite (`better-sqlite3` in WAL mode) + browser `localStorage` sync

---

## Getting Started

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env` and set your Gemini API key:

```bash
cp .env.example .env
```

```env
GEMINI_API_KEY="your_gemini_api_key_here"
APP_URL="http://localhost:3000"
```

> **Note:** If `GEMINI_API_KEY` is omitted or reaches free-tier limits (`429`), SOCIALMATE automatically falls back to its local rule-based **Offline Mode** so the app continues working without dead screens.

### 3. Run in Development Mode

```bash
npm run dev
```

The app and API server run together on **`http://localhost:3000`**.

### 4. Type-Check & Build for Production

```bash
npm run lint
npm run build
NODE_ENV=production npm start
```

---

## Safety, Privacy & Honesty Guardrails

- **Human-in-the-Loop Only**: SOCIALMATE drafts replies and never auto-sends messages to external platforms without explicit user review and approval.
- **Official & Authorized Boundaries**: Designed around user-provided messages and authorized workflows — never scrapes or bypasses platform restrictions.
- **No Fabricated Personal Details**: Friend Q&A and agent briefings are strictly grounded in SQLite records and tool outputs; missing context returns *"I don't have enough information yet"*.
- **Server-Side Key Isolation**: `GEMINI_API_KEY` is kept exclusively on the backend server and is never exposed to browser code.
