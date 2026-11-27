CREATE TABLE "members" (
	"user_id" text PRIMARY KEY NOT NULL,
	"role" varchar(16) NOT NULL,
	"location_id" integer,
	"active" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
