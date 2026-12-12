# Task Status

Update your row in the same PR that completes the task. Statuses: `todo`, `in-progress`, `blocked`, `done`.

| ID | Title | Depends on | Status | PR |
|---|---|---|---|---|
| T001 | Monorepo scaffold | none | done | |
| T002 | Shared package foundations | T001 | done | |
| T003 | API scaffold | T001, T002 | done | |
| T004 | Web scaffold | T001, T002 | done | |
| T005 | D1, Drizzle and auth tables | T003 | done | |
| T006 | CI pipeline and test harness | T003, T004 | done | |
| T007 | Single-Worker routing and deploy config | T003, T004 | done | |
| T010 | Sessions, auth middleware, CSRF | T005 | done | |
| T011 | Bootstrap admin | T005 | done | |
| T012 | Email provider and email queue | T003, T005 | done | |
| T013 | Invite API | T010, T012 | done | |
| T014 | Google OAuth flow | T010, T011, T013 | done | |
| T015 | Auth UI and route guards | T004, T014 | done | |
| T016 | Account, profile and devices | T010, T015 | done | |
| T017 | Admin members and invites UI | T013, T015 | done | |
| T018 | Rate limiting and security headers | T010 | done | |
| T019 | Activity events and event bus | T003, T005 | done | |
| T020 | Policy module, projects and membership API | T010, T019 | done | |
| T021 | Milestones API | T020 | done | |
| T022 | Tasks API | T021 | done | |
| T023 | Task comments API | T022 | done | |
| T024 | Todos API | T022 | done | |
| T025 | Projects UI | T015, T020 | done | |
| T026 | Milestones UI | T021, T025 | done | |
| T027 | Kanban and list UI | T022, T025 | done | |
| T028 | Task detail, comments and todos UI | T023, T024, T027 | done | |
| T029 | Personal workspace UI | T015, T022, T024 | done | |
| T030 | Notes API | T020 | done | |
| T031 | Notes editor UI | T025, T030 | done | |
| T032 | Files and documents API | T020, T030 | done | |
| T033 | Documents UI | T025, T031, T032 | todo | |
| T034 | Global search | T022, T030, T032 | todo | |
| T040 | Channels and membership API | T020 | done | |
| T041 | Durable Objects and WebSocket gateway | T010, T040 | done | |
| T042 | Messages API | T041 | todo | |
| T043 | Chat UI core | T015, T042 | todo | |
| T044 | Mentions | T043 | todo | |
| T045 | Slash command registry and /task | T044 | todo | |
| T046 | Polls | T045 | todo | |
| T047 | Reminders | T045, T060 | todo | |
| T048 | Chat attachments and DM sharing | T032, T042 | todo | |
| T049 | Typing, presence, read receipts, unread | T043 | todo | |
| T050 | Side chats | T040, T043 | todo | |
| T060 | Notifications core | T019, T041 | todo | |
| T061 | Web push | T060 | todo | |
| T062 | Critical email escalation | T012, T060 | todo | |
| T063 | Notification preferences and center UI | T015, T060, T061 | todo | |
| T064 | Calendar API | T019, T020 | done | |
| T065 | Calendar UI | T025, T064 | done | |
| T066 | Event reminders and notifications | T060, T064 | todo | |
| T067 | Activity feed | T019, T025 | done | |
| T070 | PWA | T004, T061 | todo | |
| T071 | Accessibility audit | all UI tasks | todo | |
| T072 | E2E journeys | T071 | todo | |
| T073 | Production runbook | T007, T062 | todo | |
