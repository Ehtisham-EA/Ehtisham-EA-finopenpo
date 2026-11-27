CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp,
	"refresh_token_expires_at" timestamp,
	"scope" text,
	"password" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "events" (
	"global_seq" serial PRIMARY KEY NOT NULL,
	"stream_type" varchar(32) NOT NULL,
	"stream_id" integer NOT NULL,
	"version" integer NOT NULL,
	"event_type" varchar(64) NOT NULL,
	"payload" text NOT NULL,
	"user_uid" varchar(255) NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "events_stream_version_uq" UNIQUE("stream_type","stream_id","version")
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cities" (
	"id" integer PRIMARY KEY NOT NULL,
	"name" varchar(120) NOT NULL,
	"state_code" varchar(2) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fiscal_settings" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_uid" varchar(255) NOT NULL,
	"company_name" varchar(255) NOT NULL,
	"trade_name" varchar(255),
	"tax_id" varchar(14) NOT NULL,
	"state_tax_id" varchar(20) NOT NULL,
	"tax_regime" integer NOT NULL,
	"state_code" varchar(2) NOT NULL,
	"city_code" varchar(7) NOT NULL,
	"city_name" varchar(100) NOT NULL,
	"street" varchar(255) NOT NULL,
	"street_number" varchar(10) NOT NULL,
	"district" varchar(100) NOT NULL,
	"zip_code" varchar(8) NOT NULL,
	"address_complement" varchar(100),
	"environment" integer DEFAULT 2 NOT NULL,
	"nfe_series" integer DEFAULT 1,
	"nfce_series" integer DEFAULT 1,
	"next_nfe_number" integer DEFAULT 1,
	"next_nfce_number" integer DEFAULT 1,
	"csc_id" varchar(10),
	"csc_token" varchar(50),
	"certificate_pfx" "bytea",
	"certificate_password" text,
	"certificate_valid_until" timestamp,
	"default_ncm" varchar(8) DEFAULT '00000000',
	"default_cfop" varchar(4) DEFAULT '5102',
	"default_icms_cst" varchar(3) DEFAULT '00',
	"default_pis_cst" varchar(2) DEFAULT '99',
	"default_cofins_cst" varchar(2) DEFAULT '99',
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	CONSTRAINT "fiscal_settings_user_uid_unique" UNIQUE("user_uid")
);
--> statement-breakpoint
CREATE TABLE "invoice_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"invoice_id" integer NOT NULL,
	"event_type" varchar(30) NOT NULL,
	"sequence" integer DEFAULT 1,
	"protocol_number" varchar(20),
	"status_code" integer,
	"reason" text,
	"request_xml" text,
	"response_xml" text,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "invoice_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"invoice_id" integer NOT NULL,
	"product_id" integer,
	"item_number" integer NOT NULL,
	"product_code" varchar(60) NOT NULL,
	"description" varchar(120) NOT NULL,
	"ncm" varchar(8) NOT NULL,
	"cfop" varchar(4) NOT NULL,
	"unit_of_measure" varchar(6) DEFAULT 'UN',
	"quantity" integer NOT NULL,
	"unit_price" integer NOT NULL,
	"total_price" integer NOT NULL,
	"icms_cst" varchar(3),
	"icms_rate" integer DEFAULT 0,
	"icms_amount" integer DEFAULT 0,
	"pis_cst" varchar(2),
	"cofins_cst" varchar(2),
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "invoices" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_uid" varchar(255) NOT NULL,
	"order_id" integer,
	"model" integer NOT NULL,
	"series" integer NOT NULL,
	"number" integer NOT NULL,
	"access_key" varchar(44),
	"operation_nature" varchar(60) DEFAULT 'VENDA',
	"operation_type" integer DEFAULT 1,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"environment" integer NOT NULL,
	"request_xml" text,
	"response_xml" text,
	"protocol_xml" text,
	"protocol_number" varchar(20),
	"status_code" integer,
	"status_message" text,
	"issued_at" timestamp NOT NULL,
	"authorized_at" timestamp,
	"total_amount" integer NOT NULL,
	"is_contingency" boolean DEFAULT false,
	"contingency_type" varchar(20),
	"contingency_at" timestamp,
	"contingency_reason" text,
	"recipient_tax_id" varchar(14),
	"recipient_name" varchar(255),
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_events" ADD CONSTRAINT "invoice_events_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_userId_idx" ON "account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "events_user_read_idx" ON "events" USING btree ("user_uid","stream_type","global_seq");--> statement-breakpoint
CREATE INDEX "events_stream_idx" ON "events" USING btree ("stream_type","global_seq");--> statement-breakpoint
CREATE INDEX "session_userId_idx" ON "session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" USING btree ("identifier");