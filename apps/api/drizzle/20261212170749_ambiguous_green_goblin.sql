CREATE TABLE `folders` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`project_id` text,
	`parent_id` text,
	`name` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`parent_id`) REFERENCES `folders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "ck_folders_kind" CHECK("folders"."kind" IN ('note','document')),
	CONSTRAINT "ck_folders_parent" CHECK("folders"."parent_id" IS NULL OR "folders"."parent_id" <> "folders"."id")
);
--> statement-breakpoint
CREATE INDEX `ix_folders_scope` ON `folders` (`kind`,`project_id`,`parent_id`) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX `ix_folders_owner` ON `folders` (`kind`,`created_by`) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE TABLE `notes` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text,
	`folder_id` text,
	`visibility` text DEFAULT 'public' NOT NULL,
	`title` text NOT NULL,
	`body_md` text DEFAULT '' NOT NULL,
	`created_by` text NOT NULL,
	`last_edited_by` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`folder_id`) REFERENCES `folders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`last_edited_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "ck_notes_visibility" CHECK("notes"."visibility" IN ('private','public')),
	CONSTRAINT "ck_notes_project_or_private" CHECK("notes"."project_id" IS NOT NULL OR "notes"."visibility" = 'private')
);
--> statement-breakpoint
CREATE INDEX `ix_notes_project` ON `notes` (`project_id`,`updated_at`) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX `ix_notes_folder` ON `notes` (`folder_id`,`updated_at`) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX `ix_notes_owner` ON `notes` (`created_by`,`updated_at`) WHERE deleted_at IS NULL;
--> statement-breakpoint
CREATE VIRTUAL TABLE `notes_fts` USING fts5(ref_id UNINDEXED, title, body, tokenize = 'unicode61 remove_diacritics 2');
--> statement-breakpoint
CREATE TRIGGER notes_ai AFTER INSERT ON notes WHEN new.deleted_at IS NULL BEGIN
  INSERT INTO notes_fts(ref_id, title, body) VALUES (new.id, new.title, new.body_md);
END;
--> statement-breakpoint
CREATE TRIGGER notes_au AFTER UPDATE ON notes BEGIN
  DELETE FROM notes_fts WHERE ref_id = old.id;
  INSERT INTO notes_fts(ref_id, title, body) SELECT new.id, new.title, new.body_md WHERE new.deleted_at IS NULL;
END;
--> statement-breakpoint
CREATE TRIGGER notes_ad AFTER DELETE ON notes BEGIN
  DELETE FROM notes_fts WHERE ref_id = old.id;
END;