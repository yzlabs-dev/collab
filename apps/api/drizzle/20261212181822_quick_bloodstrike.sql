CREATE TABLE `message_attachments` (
	`message_id` text NOT NULL,
	`file_id` text NOT NULL,
	`document_id` text,
	`position` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`message_id`, `file_id`),
	FOREIGN KEY (`message_id`) REFERENCES `messages`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`document_id`) REFERENCES `documents`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `message_mentions` (
	`message_id` text NOT NULL,
	`target_type` text NOT NULL,
	`target_id` text DEFAULT '' NOT NULL,
	PRIMARY KEY(`message_id`, `target_type`, `target_id`),
	FOREIGN KEY (`message_id`) REFERENCES `messages`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "message_mentions_target_type_check" CHECK("message_mentions"."target_type" in ('user','all','task','milestone','document','note'))
);
--> statement-breakpoint
CREATE INDEX `ix_mentions_target` ON `message_mentions` (`target_type`,`target_id`);--> statement-breakpoint
CREATE TABLE `message_reactions` (
	`message_id` text NOT NULL,
	`user_id` text NOT NULL,
	`emoji` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`message_id`, `user_id`, `emoji`),
	FOREIGN KEY (`message_id`) REFERENCES `messages`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `messages` (
	`id` text PRIMARY KEY NOT NULL,
	`channel_id` text NOT NULL,
	`author_id` text,
	`kind` text DEFAULT 'user' NOT NULL,
	`body` text NOT NULL,
	`client_msg_id` text,
	`created_at` integer NOT NULL,
	`edited_at` integer,
	`deleted_at` integer,
	FOREIGN KEY (`channel_id`) REFERENCES `channels`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "messages_kind_check" CHECK("messages"."kind" in ('user','system','poll'))
);
--> statement-breakpoint
CREATE INDEX `ix_messages_channel` ON `messages` (`channel_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_messages_idem` ON `messages` (`channel_id`,`author_id`,`client_msg_id`) WHERE "messages"."client_msg_id" is not null;
--> statement-breakpoint
CREATE VIRTUAL TABLE `messages_fts` USING fts5(ref_id UNINDEXED, body, tokenize = 'unicode61 remove_diacritics 2');
--> statement-breakpoint
CREATE TRIGGER messages_ai AFTER INSERT ON messages WHEN new.deleted_at IS NULL BEGIN
  INSERT INTO messages_fts(ref_id, body) VALUES (new.id, new.body);
END;
--> statement-breakpoint
CREATE TRIGGER messages_au AFTER UPDATE ON messages BEGIN
  DELETE FROM messages_fts WHERE ref_id = old.id;
  INSERT INTO messages_fts(ref_id, body) SELECT new.id, new.body WHERE new.deleted_at IS NULL;
END;
--> statement-breakpoint
CREATE TRIGGER messages_ad AFTER DELETE ON messages BEGIN
  DELETE FROM messages_fts WHERE ref_id = old.id;
END;