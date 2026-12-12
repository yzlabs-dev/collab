CREATE TABLE `activity_events` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`actor_id` text,
	`project_id` text,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`audience` text NOT NULL,
	`audience_user_id` text,
	`payload` text DEFAULT '{}' NOT NULL,
	`created_at` integer NOT NULL,
	`processed_at` integer,
	FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`audience_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "activity_audience_check" CHECK("activity_events"."audience" in ('project', 'user', 'admins')),
	CONSTRAINT "activity_user_audience_check" CHECK("activity_events"."audience" <> 'user' or "activity_events"."audience_user_id" is not null)
);
--> statement-breakpoint
CREATE INDEX `ix_activity_project` ON `activity_events` (`project_id`,`id`);--> statement-breakpoint
CREATE INDEX `ix_activity_user` ON `activity_events` (`audience_user_id`,`id`);