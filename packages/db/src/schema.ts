import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

export const roleEnum = pgEnum('role', ['user', 'demo_admin', 'admin']);

const id = () => uuid('id').primaryKey().default(sql`gen_random_uuid()`);
const timestamptz = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => timestamptz('created_at').notNull().defaultNow();
const userRef = () =>
  uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' });
const filmRef = () =>
  text('film_slug')
    .notNull()
    .references(() => films.slug, { onDelete: 'cascade' });

export const users = pgTable('users', {
  id: id(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: roleEnum('role').notNull().default('user'),
  emailConfirmedAt: timestamptz('email_confirmed_at'),
  createdAt: createdAt(),
});

export const sessions = pgTable(
  'sessions',
  {
    id: id(),
    userId: userRef(),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamptz('expires_at').notNull(),
    createdAt: createdAt(),
    lastSeenAt: timestamptz('last_seen_at').notNull().defaultNow(),
  },
  (t) => [index('sessions_user_id_idx').on(t.userId)],
);

export const emailTokens = pgTable(
  'email_tokens',
  {
    id: id(),
    userId: userRef(),
    tokenHash: text('token_hash').notNull().unique(),
    purpose: text('purpose').notNull().default('confirm_email'),
    expiresAt: timestamptz('expires_at').notNull(),
    usedAt: timestamptz('used_at'),
  },
  (t) => [index('email_tokens_user_id_idx').on(t.userId)],
);

export const films = pgTable('films', {
  slug: text('slug').primaryKey(),
  title: text('title').notNull(),
  synopsis: text('synopsis').notNull(),
  year: integer('year').notNull(),
  durationSeconds: integer('duration_seconds').notNull(),
  posterPath: text('poster_path').notNull(),
  masterPath: text('master_path').notNull(),
  licenseName: text('license_name').notNull(),
  licenseUrl: text('license_url').notNull(),
  licenseCredit: text('license_credit').notNull(),
  published: boolean('published').notNull().default(false),
  createdAt: createdAt(),
  updatedAt: timestamptz('updated_at').notNull().defaultNow(),
});

export const filmSubtitles = pgTable(
  'film_subtitles',
  {
    filmSlug: filmRef(),
    lang: text('lang').notNull(),
    label: text('label').notNull(),
    path: text('path').notNull(),
    isDefault: boolean('is_default').notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.filmSlug, t.lang] })],
);

export const watchProgress = pgTable(
  'watch_progress',
  {
    userId: userRef(),
    filmSlug: filmRef(),
    positionSeconds: integer('position_seconds').notNull(),
    durationSeconds: integer('duration_seconds').notNull(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.filmSlug] })],
);

export const watchlist = pgTable(
  'watchlist',
  {
    userId: userRef(),
    filmSlug: filmRef(),
    addedAt: timestamptz('added_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.filmSlug] })],
);

export const rateLimits = pgTable(
  'rate_limits',
  {
    key: text('key').notNull(),
    windowStart: timestamptz('window_start').notNull(),
    count: integer('count').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.key, t.windowStart] })],
);

export const pipelineRunStatusEnum = pgEnum('pipeline_run_status', [
  'queued',
  'processing',
  'ready',
  'failed',
]);
export const pipelineRenditionStatusEnum = pgEnum('pipeline_rendition_status', [
  'queued',
  'processing',
  'done',
  'failed',
]);

/**
 * Uma execução do pipeline de conversão. `finishedCount`/`doneCount` são a junção das 4
 * renditions (incrementados atomicamente por `finishRendition`); `masterAssembledAt` garante
 * que só um worker monta o master.
 */
export const pipelineRuns = pgTable(
  'pipeline_runs',
  {
    id: id(),
    userId: userRef(),
    clipSlug: text('clip_slug').notNull(),
    status: pipelineRunStatusEnum('status').notNull().default('queued'),
    error: text('error'),
    createdAt: createdAt(),
    readyAt: timestamptz('ready_at'),
    finishedCount: integer('finished_count').notNull().default(0),
    doneCount: integer('done_count').notNull().default(0),
    masterAssembledAt: timestamptz('master_assembled_at'),
  },
  (t) => [
    index('pipeline_runs_user_id_status_idx').on(t.userId, t.status),
    index('pipeline_runs_created_at_idx').on(t.createdAt),
  ],
);

export const pipelineRenditions = pgTable(
  'pipeline_renditions',
  {
    runId: uuid('run_id')
      .notNull()
      .references(() => pipelineRuns.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    status: pipelineRenditionStatusEnum('status').notNull().default('queued'),
    startedAt: timestamptz('started_at'),
    finishedAt: timestamptz('finished_at'),
    durationMs: integer('duration_ms'),
    outputBytes: bigint('output_bytes', { mode: 'number' }),
    segmentCount: integer('segment_count'),
    error: text('error'),
    attempts: integer('attempts').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.runId, t.name] })],
);

export const usageSnapshots = pgTable('usage_snapshots', {
  id: id(),
  takenAt: timestamptz('taken_at').notNull().defaultNow(),
  metric: text('metric').notNull(),
  value: doublePrecision('value').notNull(),
  limit: doublePrecision('limit').notNull(),
  source: text('source', { enum: ['aws', 'cloudflare'] }).notNull(),
});

/** Trava de custo: linha única (`id = 1`), inserida pela migração. */
export const costLock = pgTable(
  'cost_lock',
  {
    id: integer('id').primaryKey().default(1),
    locked: boolean('locked').notNull().default(false),
    reason: text('reason'),
    lockedAt: timestamptz('locked_at'),
    releasedAt: timestamptz('released_at'),
    consecutiveFailures: integer('consecutive_failures').notNull().default(0),
  },
  (t) => [check('cost_lock_single_row', sql`${t.id} = 1`)],
);
