CREATE TABLE `calendar_event_attendees` (
	`event_id` text NOT NULL,
	`user_id` text NOT NULL,
	`response` text DEFAULT 'pending' NOT NULL,
	`responded_at` integer,
	PRIMARY KEY(`event_id`, `user_id`),
	FOREIGN KEY (`event_id`) REFERENCES `calendar_events`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ck_calendar_event_attendees_response" CHECK("calendar_event_attendees"."response" IN ('pending','accepted','declined'))
);
--> statement-breakpoint
CREATE TABLE `calendar_event_reminders` (
	`event_id` text NOT NULL,
	`offset_minutes` integer NOT NULL,
	PRIMARY KEY(`event_id`, `offset_minutes`),
	FOREIGN KEY (`event_id`) REFERENCES `calendar_events`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ck_calendar_event_reminders_offset" CHECK("calendar_event_reminders"."offset_minutes" BETWEEN 0 AND 10080)
);
--> statement-breakpoint
CREATE TABLE `calendar_events` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text,
	`visibility` text DEFAULT 'public' NOT NULL,
	`title` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`location` text DEFAULT '' NOT NULL,
	`meeting_url` text,
	`starts_at` integer NOT NULL,
	`ends_at` integer NOT NULL,
	`all_day` integer DEFAULT false NOT NULL,
	`timezone` text DEFAULT 'UTC' NOT NULL,
	`status` text DEFAULT 'scheduled' NOT NULL,
	`created_by` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`cancelled_at` integer,
	`deleted_at` integer,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "ck_calendar_events_visibility" CHECK("calendar_events"."visibility" IN ('private','public')),
	CONSTRAINT "ck_calendar_events_status" CHECK("calendar_events"."status" IN ('scheduled','cancelled')),
	CONSTRAINT "ck_calendar_events_range" CHECK("calendar_events"."ends_at" >= "calendar_events"."starts_at"),
	CONSTRAINT "ck_calendar_events_project_or_private" CHECK("calendar_events"."project_id" IS NOT NULL OR "calendar_events"."visibility" = 'private')
);
--> statement-breakpoint
CREATE INDEX `ix_events_range` ON `calendar_events` (`starts_at`,`ends_at`) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX `ix_events_project` ON `calendar_events` (`project_id`,`starts_at`) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE TABLE `calendar_reminder_dispatches` (
	`event_id` text NOT NULL,
	`user_id` text NOT NULL,
	`offset_minutes` integer NOT NULL,
	`starts_at_snapshot` integer NOT NULL,
	`sent_at` integer NOT NULL,
	PRIMARY KEY(`event_id`, `user_id`, `offset_minutes`, `starts_at_snapshot`)
);
