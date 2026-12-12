CREATE TABLE `documents` (
	`id` text PRIMARY KEY NOT NULL,
	`file_id` text NOT NULL,
	`project_id` text,
	`folder_id` text,
	`visibility` text DEFAULT 'public' NOT NULL,
	`name` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`folder_id`) REFERENCES `folders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "ck_documents_visibility" CHECK("documents"."visibility" IN ('private','public')),
	CONSTRAINT "ck_documents_project_or_private" CHECK("documents"."project_id" IS NOT NULL OR "documents"."visibility" = 'private')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `documents_file_id_unique` ON `documents` (`file_id`);--> statement-breakpoint
CREATE INDEX `ix_documents_project` ON `documents` (`project_id`,`created_at`) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX `ix_documents_folder` ON `documents` (`folder_id`,`created_at`) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX `ix_documents_owner` ON `documents` (`created_by`,`created_at`) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE TABLE `files` (
	`id` text PRIMARY KEY NOT NULL,
	`r2_key` text NOT NULL,
	`name` text NOT NULL,
	`mime_type` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`uploaded_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`uploaded_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `files_r2_key_unique` ON `files` (`r2_key`);--> statement-breakpoint
CREATE VIRTUAL TABLE `documents_fts` USING fts5(ref_id UNINDEXED, name, tokenize = 'unicode61 remove_diacritics 2');
--> statement-breakpoint
CREATE TRIGGER documents_ai AFTER INSERT ON documents WHEN new.deleted_at IS NULL BEGIN
  INSERT INTO documents_fts(ref_id, name) VALUES (new.id, new.name);
END;
--> statement-breakpoint
CREATE TRIGGER documents_au AFTER UPDATE ON documents BEGIN
  DELETE FROM documents_fts WHERE ref_id = old.id;
  INSERT INTO documents_fts(ref_id, name) SELECT new.id, new.name WHERE new.deleted_at IS NULL;
END;
--> statement-breakpoint
CREATE TRIGGER documents_ad AFTER DELETE ON documents BEGIN
  DELETE FROM documents_fts WHERE ref_id = old.id;
END;
