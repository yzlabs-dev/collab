# Task Status

Update your row in the same PR that completes the task. Statuses: `todo`, `in-progress`, `blocked`, `done`.

| ID | Title | Depends on | Status | PR |
|---|---|---|---|---|
| T001 | Monorepo scaffold | none | done | |
| T002 | Shared package foundations | T001 | done | |
| T003 | API scaffold | T001, T002 | todo | |
| T004 | Web scaffold | T001, T002 | todo | |
| T005 | D1, Drizzle and auth tables | T003 | todo | |
| T006 | CI pipeline and test harness | T003, T004 | todo | |
| T007 | Single-Worker routing and deploy config | T003, T004 | todo | |
| T010 | Sessions, auth middleware, CSRF | T005 | todo | |
| T011 | Bootstrap admin | T005 | todo | |
| T012 | Email provider and email queue | T003, T005 | todo | |
| T013 | Invite API | T010, T012 | todo | |
| T014 | Google OAuth flow | T010, T011, T013 | todo | |
| T015 | Auth UI and route guards | T004, T014 | todo | |
| T016 | Account, profile and devices | T010, T015 | todo | |
| T017 | Admin members and invites UI | T013, T015 | todo | |
| T018 | Rate limiting and security headers | T010 | todo | |
| T019 | Activity events and event bus | T003, T005 | todo | |
| T020 | Policy module, projects and membership API | T010, T019 | todo | |
| T021 | Milestones API | T020 | todo | |
| T022 | Tasks API | T021 | todo | |
| T023 | Task comments API | T022 | todo | |
| T024 | Todos API | T022 | todo | |
| T025 | Projects UI | T015, T020 | todo | |
| T026 | Milestones UI | T021, T025 | todo | |
| T027 | Kanban and list UI | T022, T025 | todo | |
| T028 | Task detail, comments and todos UI | T023, T024, T027 | todo | |
| T029 | Personal workspace UI | T015, T022, T024 | todo | |
| T030 | Notes API | T020 | todo | |
| T031 | Notes editor UI | T025, T030 | todo | |
| T032 | Files and documents API | T020, T030 | todo | |
| T033 | Documents UI | T025, T031, T032 | todo | |
| T034 | Global search | T022, T030, T032 | todo | |
| T040 | Channels and membership API | T020 | todo | |
| T041 | Durable Objects and WebSocket gateway | T010, T040 | todo | |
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
| T064 | Calendar API | T019, T020 | todo | |
| T065 | Calendar UI | T025, T064 | todo | |
| T066 | Event reminders and notifications | T060, T064 | todo | |
| T067 | Activity feed | T019, T025 | todo | |
| T070 | PWA | T004, T061 | todo | |
| T071 | Accessibility audit | all UI tasks | todo | |
| T072 | E2E journeys | T071 | todo | |
| T073 | Production runbook | T007, T062 | todo | |
