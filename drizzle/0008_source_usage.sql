CREATE TABLE "source_usage" (
	"day" text NOT NULL,
	"source" text NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"last_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "source_usage_day_source_pk" PRIMARY KEY("day","source")
);
