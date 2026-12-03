import {sqliteTable,text,index} from 'drizzle-orm/sqlite-core';
// V9 append-only prediction/outcome ledger. No V8 records are migrated/rewritten.
export const v9Snapshots=sqliteTable('v9_snapshots',{
 id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),raceId:text('race_id').notNull(),raceDate:text('race_date').notNull(),track:text('track').notNull(),version:text('version').notNull(),createdAt:text('created_at').notNull(),timing:text('timing').notNull(),inputHash:text('input_hash').notNull(),payload:text('payload').notNull(),
},t=>[index('v9_snapshot_owner_time').on(t.ownerId,t.createdAt)]);
export const v9Outcomes=sqliteTable('v9_outcomes',{
 id:text('id').primaryKey(),snapshotId:text('snapshot_id').notNull().references(()=>v9Snapshots.id),ownerId:text('owner_id').notNull(),createdAt:text('created_at').notNull(),resultHash:text('result_hash').notNull(),payload:text('payload').notNull(),
},t=>[index('v9_outcome_snapshot').on(t.snapshotId,t.createdAt)]);
