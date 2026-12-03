CREATE TABLE `v9_outcomes` (
	`id` text PRIMARY KEY NOT NULL,
	`snapshot_id` text NOT NULL,
	`owner_id` text NOT NULL,
	`created_at` text NOT NULL,
	`result_hash` text NOT NULL,
	`payload` text NOT NULL,
	FOREIGN KEY (`snapshot_id`) REFERENCES `v9_snapshots`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `v9_outcome_snapshot` ON `v9_outcomes` (`snapshot_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `v9_snapshots` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`race_id` text NOT NULL,
	`race_date` text NOT NULL,
	`track` text NOT NULL,
	`version` text NOT NULL,
	`created_at` text NOT NULL,
	`timing` text NOT NULL,
	`input_hash` text NOT NULL,
	`payload` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `v9_snapshot_owner_time` ON `v9_snapshots` (`owner_id`,`created_at`);