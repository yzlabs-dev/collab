# Roadmap and Task Index

Tasks live in `tasks/T###-*.md`. Each is small enough for one agent session (roughly half a day to a day of work) and lists its own dependencies, docs to read, scope, files, acceptance criteria and tests. Track status in `tasks/STATUS.md`.

## Phases

| Phase | Goal | Tasks |
|---|---|---|
| 0 Foundations | Repo, shared package, API and web skeletons, DB, CI, deploy plumbing | T001–T007 |
| 1 Auth and admin | Invite-only Google sign-in, sessions, admin tools, email, event bus | T010–T019 |
| 2 Projects and work | Projects, milestones, tasks, todos with UI | T020–T029 |
| 3 Notes, documents, search | Notes editor, R2 documents, global search | T030–T034 |
| 4 Chat | Durable Objects, WebSocket, messages, mentions, commands, polls, reminders, side chats | T040–T050 |
| 5 Notifications and calendar | Notification pipeline, push, critical email, calendar, activity feed | T060–T067 |
| 6 Hardening and release | PWA, accessibility, E2E, production runbook | T070–T073 |

## Dependency graph (summary)

```mermaid
flowchart TD
  T001 --> T002 --> T003 & T004
  T003 --> T005 --> T010 & T011 & T012 & T019
  T003 & T004 --> T006 & T007
  T010 & T012 --> T013 --> T014
  T011 --> T014
  T004 & T014 --> T015 --> T016 & T017
  T010 --> T018
  T010 & T019 --> T020 --> T021 --> T022 --> T023 & T024
  T015 & T020 --> T025 --> T026 & T027
  T022 & T025 --> T027 --> T028
  T023 & T024 --> T028
  T020 --> T030 & T040
  T030 & T025 --> T031
  T030 --> T032
  T025 & T031 & T032 --> T033
  T022 & T030 & T032 --> T034
  T040 & T010 --> T041 --> T042 --> T043 --> T044 --> T045 --> T046
  T042 & T032 --> T048
  T043 --> T049 & T050
  T019 & T041 --> T060 --> T061 & T062
  T060 & T061 --> T063
  T045 & T060 --> T047
  T020 & T019 --> T064 --> T065
  T064 & T060 --> T066
  T019 & T025 --> T067
  T004 & T061 --> T070
  T070 --> T071 --> T072
  T007 & T062 --> T073
```

## Parallelism guide

After T005, these tracks can run in parallel by different agents:

| Track | Tasks |
|---|---|
| A. Auth | T010 → T013 → T014 → T015 → T016, T017 (T011, T012, T018 alongside) |
| B. Platform | T006, T007, T019 |
| C. Work (after T020) | T021 → T022 → T023, T024 and UI tasks T025–T029 |
| D. Content (after T020) | T030 → T031; T030 → T032; T033 after T031 and T032; T034 after T022, T030 and T032 |
| E. Chat (after T020 and T010) | T040 → T041 → T042 → T043 → T044–T050 |
| F. Calendar (after T020 and T019) | T064, T065 |

Merge order matters only along dependency edges. `packages/shared` changes should be small and additive, and merged quickly to limit conflicts.

## Task index

| ID | Title | Depends on | Requirements |
|---|---|---|---|
| T001 | Monorepo scaffold | none | NFR |
| T002 | Shared package foundations | T001 | NFR-03, NFR-06 |
| T003 | API scaffold | T001, T002 | NFR-04, NFR-06 |
| T004 | Web scaffold | T001, T002 | PWA-02 |
| T005 | D1, Drizzle and auth tables | T003 | AUTH-01 |
| T006 | CI pipeline and test harness | T003, T004 | NFR |
| T007 | Single-Worker routing and deploy config | T003, T004 | NFR |
| T010 | Sessions, auth middleware, CSRF | T005 | AUTH-07, AUTH-08 |
| T011 | Bootstrap admin | T005 | AUTH-07 |
| T012 | Email provider and email queue | T003, T005 | AUTH-02 |
| T013 | Invite API | T010, T012 | AUTH-02, AUTH-03 |
| T014 | Google OAuth flow | T010, T011, T013 | AUTH-01, 04, 05, 06 |
| T015 | Auth UI and route guards | T004, T014 | AUTH-01, 04 |
| T016 | Account, profile and devices | T010, T015 | AUTH-08 |
| T017 | Admin members and invites UI | T013, T015 | ROL-02, AUTH-09 |
| T018 | Rate limiting and security headers | T010 | AUTH-10 |
| T019 | Activity events and event bus | T003, T005 | NTF-05 |
| T020 | Policy module, projects and membership API | T010, T019 | PRJ-01…05, ROL-03, 04 |
| T021 | Milestones API | T020 | MIL-01, 02 |
| T022 | Tasks API | T021 | TSK-01…06 |
| T023 | Task comments API | T022 | TSK-04 |
| T024 | Todos API | T022 | TODO-01, 02 |
| T025 | Projects UI | T015, T020 | PRJ-02, 03 |
| T026 | Milestones UI | T021, T025 | MIL-01, 02 |
| T027 | Kanban and list UI | T022, T025 | TSK-02, PWA-04 |
| T028 | Task detail, comments and todos UI | T023, T024, T027 | TSK-04, TODO-01 |
| T029 | Personal workspace UI | T015, T022, T024 | TSK-03, 06, TODO-01 |
| T030 | Notes API | T020 | NOTE-01, 03, 05, 06 |
| T031 | Notes editor UI | T025, T030 | NOTE-01…06 |
| T032 | Files and documents API | T020, T030 | DOC-01…04, 06 |
| T033 | Documents UI | T025, T031, T032 | DOC-01…03, 06 |
| T034 | Global search | T022, T030, T032 | SRCH-01 |
| T040 | Channels and membership API | T020 | CHAT-01, 07, 08 |
| T041 | Durable Objects and WebSocket gateway | T010, T040 | CHAT-03 |
| T042 | Messages API | T041 | CHAT-02, 06 |
| T043 | Chat UI core | T015, T042 | CHAT-02, 03 |
| T044 | Mentions | T043 | CHAT-04 |
| T045 | Slash command registry and /task | T044 | CHAT-05 |
| T046 | Polls | T045 | CHAT-05 |
| T047 | Reminders | T045, T060 | CHAT-05 |
| T048 | Chat attachments and DM sharing | T032, T042 | CHAT-02, DOC-05 |
| T049 | Typing, presence, read receipts, unread | T043 | CHAT-03 |
| T050 | Side chats | T040, T043 | CHAT-07 |
| T060 | Notifications core | T019, T041 | NTF-01, 06 |
| T061 | Web push | T060 | NTF-02 |
| T062 | Critical email escalation | T012, T060 | NTF-03 |
| T063 | Notification preferences and center UI | T015, T060, T061 | NTF-01, 04 |
| T064 | Calendar API | T019, T020 | CAL-01…05 |
| T065 | Calendar UI | T025, T064 | CAL-01…04 |
| T066 | Event reminders and notifications | T060, T064 | CAL-04 |
| T067 | Activity feed | T019, T025 | NTF-05 |
| T070 | PWA | T004, T061 | PWA-01 |
| T071 | Accessibility audit | all UI tasks | PWA-03 |
| T072 | E2E journeys | T071 | NFR-07 |
| T073 | Production runbook | T007, T062 | NFR |

Note on T044 and T047: mention and reminder tasks emit activity events through the T019 helper. The notification side is built in T060. Until T060 merges, those events are simply recorded with no recipients.

## Milestones for the owner

| Milestone | Reached when |
|---|---|
| M1 Walking skeleton | T001–T007 done. A "hello" page and `/api/v1/health` deployed to the Cloudflare domain |
| M2 Team can sign in | T010–T018 done. Admin can invite a teammate who signs in with Google |
| M3 Projects work | T020–T029 done. Projects, milestones, kanban, todos usable |
| M4 Knowledge | T030–T034 done. Notes, documents, search |
| M5 Chat | T040–T050 done |
| M6 Stay informed | T060–T067 done |
| M7 Release | T070–T073 done. Installable, accessible, tested, runbook complete |

## Explicitly postponed (post-MVP backlog)

OTP login, AI chat participants and agents, real-time co-editing, document versioning, recurring events, external calendar sync, group DMs, threads, free-form labels, workspace-wide public notes, task due-soon notifications, retention policies, user deletion and anonymization, a staging environment, error tracking, SSO beyond Google.
