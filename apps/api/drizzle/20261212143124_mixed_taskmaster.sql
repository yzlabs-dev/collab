CREATE TABLE `tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text,
	`milestone_id` text,
	`title` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'todo' NOT NULL,
	`priority` text DEFAULT 'medium' NOT NULL,
	`assignee_id` text,
	`due_date` text,
	`position` text NOT NULL,
	`visibility` text DEFAULT 'public' NOT NULL,
	`created_by` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`completed_at` integer,
	`deleted_at` integer,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`milestone_id`) REFERENCES `milestones`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`assignee_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "ck_tasks_status" CHECK("tasks"."status" IN ('todo','in_progress','in_review','done')),
	CONSTRAINT "ck_tasks_priority" CHECK("tasks"."priority" IN ('urgent','high','medium','low')),
	CONSTRAINT "ck_tasks_visibility" CHECK("tasks"."visibility" IN ('private','public')),
	CONSTRAINT "ck_tasks_project_or_private" CHECK("tasks"."project_id" IS NOT NULL OR "tasks"."visibility" = 'private'),
	CONSTRAINT "ck_tasks_milestone_project" CHECK("tasks"."milestone_id" IS NULL OR "tasks"."project_id" IS NOT NULL),
	CONSTRAINT "ck_tasks_private_assignee" CHECK("tasks"."visibility" = 'public' OR "tasks"."assignee_id" IS NULL OR "tasks"."assignee_id" = "tasks"."created_by")
);
--> statement-breakpoint
CREATE INDEX `ix_tasks_project_status` ON `tasks` (`project_id`,`status`,`position`) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX `ix_tasks_assignee` ON `tasks` (`assignee_id`,`status`) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX `ix_tasks_milestone` ON `tasks` (`milestone_id`) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX `ix_tasks_owner` ON `tasks` (`created_by`,`project_id`) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX `ix_tasks_due` ON `tasks` (`due_date`) WHERE deleted_at IS NULL AND due_date IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_tasks_slot` ON `tasks` (coalesce(project_id, 'p:' || created_by), status, position) WHERE deleted_at IS NULL;
--> statement-breakpoint
CREATE VIRTUAL TABLE `tasks_fts` USING fts5(title, description, content='tasks', content_rowid='rowid');
--> statement-breakpoint
INSERT INTO `tasks_fts`(rowid, title, description) SELECT rowid, title, description FROM `tasks`;
--> statement-breakpoint
CREATE TRIGGER `tasks_fts_ai` AFTER INSERT ON `tasks` BEGIN
  INSERT INTO `tasks_fts`(rowid, title, description) VALUES (new.rowid, new.title, new.description);
END;
--> statement-breakpoint
CREATE TRIGGER `tasks_fts_ad` AFTER DELETE ON `tasks` BEGIN
  INSERT INTO `tasks_fts`(tasks_fts, rowid, title, description) VALUES ('delete', old.rowid, old.title, old.description);
END;
--> statement-breakpoint
CREATE TRIGGER `tasks_fts_au` AFTER UPDATE OF title, description ON `tasks` BEGIN
  INSERT INTO `tasks_fts`(tasks_fts, rowid, title, description) VALUES ('delete', old.rowid, old.title, old.description);
  INSERT INTO `tasks_fts`(rowid, title, description) VALUES (new.rowid, new.title, new.description);
END;
