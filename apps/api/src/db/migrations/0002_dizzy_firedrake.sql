CREATE TYPE "public"."pipeline_rendition_status" AS ENUM('queued', 'processing', 'done', 'failed');--> statement-breakpoint
CREATE TYPE "public"."pipeline_run_status" AS ENUM('queued', 'processing', 'ready', 'failed');--> statement-breakpoint
CREATE TABLE "cost_lock" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"locked" boolean DEFAULT false NOT NULL,
	"reason" text,
	"locked_at" timestamp with time zone,
	"released_at" timestamp with time zone,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "cost_lock_single_row" CHECK ("cost_lock"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "pipeline_renditions" (
	"run_id" uuid NOT NULL,
	"name" text NOT NULL,
	"status" "pipeline_rendition_status" DEFAULT 'queued' NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"duration_ms" integer,
	"output_bytes" bigint,
	"segment_count" integer,
	"error" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "pipeline_renditions_run_id_name_pk" PRIMARY KEY("run_id","name")
);
--> statement-breakpoint
CREATE TABLE "pipeline_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"clip_slug" text NOT NULL,
	"status" "pipeline_run_status" DEFAULT 'queued' NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ready_at" timestamp with time zone,
	"finished_count" integer DEFAULT 0 NOT NULL,
	"done_count" integer DEFAULT 0 NOT NULL,
	"master_assembled_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "usage_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"taken_at" timestamp with time zone DEFAULT now() NOT NULL,
	"metric" text NOT NULL,
	"value" double precision NOT NULL,
	"limit" double precision NOT NULL,
	"source" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pipeline_renditions" ADD CONSTRAINT "pipeline_renditions_run_id_pipeline_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."pipeline_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pipeline_runs" ADD CONSTRAINT "pipeline_runs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pipeline_runs_user_id_status_idx" ON "pipeline_runs" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "pipeline_runs_created_at_idx" ON "pipeline_runs" USING btree ("created_at");--> statement-breakpoint
INSERT INTO "cost_lock" ("id") VALUES (1);