CREATE TABLE `channel_members` (
	`channel_id` text NOT NULL,
	`user_id` text NOT NULL,
	`joined_at` integer NOT NULL,
	`last_read_message_id` text,
	`muted` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`channel_id`, `user_id`),
	FOREIGN KEY (`channel_id`) REFERENCES `channels`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ix_channel_members_user` ON `channel_members` (`user_id`);--> statement-breakpoint
CREATE TABLE `channels` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`project_id` text,
	`name` text,
	`topic` text DEFAULT '' NOT NULL,
	`parent_type` text,
	`parent_id` text,
	`dm_key` text,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`last_message_id` text,
	`archived_at` integer,
	`deleted_at` integer,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "channels_kind_check" CHECK("channels"."kind" in ('project','workspace','dm','side')),
	CONSTRAINT "channels_parent_type_check" CHECK("channels"."parent_type" is null or "channels"."parent_type" in ('task','milestone','document')),
	CONSTRAINT "channels_project_check" CHECK("channels"."kind" <> 'project' or ("channels"."project_id" is not null and "channels"."name" is not null)),
	CONSTRAINT "channels_workspace_check" CHECK("channels"."kind" <> 'workspace' or ("channels"."project_id" is null and "channels"."name" is not null)),
	CONSTRAINT "channels_dm_check" CHECK("channels"."kind" <> 'dm' or ("channels"."dm_key" is not null and "channels"."project_id" is null)),
	CONSTRAINT "channels_side_check" CHECK("channels"."kind" <> 'side' or ("channels"."parent_type" is not null and "channels"."parent_id" is not null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `channels_dm_key_unique` ON `channels` (`dm_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_channels_workspace_name` ON `channels` (lower("name")) WHERE "channels"."kind" = 'workspace' and "channels"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_channels_project_name` ON `channels` (`project_id`,lower("name")) WHERE "channels"."kind" = 'project' and "channels"."deleted_at" is null;