CREATE TABLE `atlas_current` (
	`appid` integer PRIMARY KEY NOT NULL,
	`batch` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `atlas_import` (
	`id` text PRIMARY KEY NOT NULL,
	`base` text NOT NULL,
	`created` text NOT NULL,
	`published` text
);
--> statement-breakpoint
CREATE TABLE `atlas_receipt` (
	`batch` text NOT NULL,
	`part` integer NOT NULL,
	`signature` text NOT NULL,
	`summary` text NOT NULL,
	PRIMARY KEY(`batch`, `part`)
);
--> statement-breakpoint
CREATE TABLE `atlas_record` (
	`batch` text NOT NULL,
	`appid` integer NOT NULL,
	`detail` text NOT NULL,
	`card` text NOT NULL,
	`name_sort` text NOT NULL,
	`search` text NOT NULL,
	`year` integer,
	`released` integer NOT NULL,
	`class` text NOT NULL,
	`model` integer NOT NULL,
	`failed` integer NOT NULL,
	`cover` integer NOT NULL,
	`screenshots` integer NOT NULL,
	`all_positive` integer,
	`en_positive` integer,
	`exact_reviews` integer NOT NULL,
	`filters` text NOT NULL,
	PRIMARY KEY(`batch`, `appid`)
);
--> statement-breakpoint
CREATE INDEX `atlas_record_year` ON `atlas_record` (`year`,`appid`);--> statement-breakpoint
CREATE TABLE `atlas_seen` (
	`batch` text NOT NULL,
	`appid` integer NOT NULL,
	PRIMARY KEY(`batch`, `appid`)
);
--> statement-breakpoint
CREATE TABLE `atlas_state` (
	`id` integer PRIMARY KEY NOT NULL,
	`revision` text NOT NULL,
	`header` text NOT NULL,
	CONSTRAINT "atlas_state_single_row" CHECK("atlas_state"."id" = 1)
);
