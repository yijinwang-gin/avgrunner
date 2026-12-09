import {sql} from 'drizzle-orm';
import {check,index,integer,primaryKey,sqliteTable,text} from 'drizzle-orm/sqlite-core';

export const atlasState=sqliteTable('atlas_state',{
  id:integer().primaryKey(),revision:text().notNull(),header:text().notNull(),
},t=>[check('atlas_state_single_row',sql`${t.id} = 1`)]);

export const atlasImport=sqliteTable('atlas_import',{
  id:text().primaryKey(),base:text().notNull(),created:text().notNull(),published:text(),
});

export const atlasReceipt=sqliteTable('atlas_receipt',{
  batch:text().notNull(),part:integer().notNull(),signature:text().notNull(),summary:text().notNull(),
},t=>[primaryKey({columns:[t.batch,t.part]})]);

export const atlasSeen=sqliteTable('atlas_seen',{
  batch:text().notNull(),appid:integer().notNull(),
},t=>[primaryKey({columns:[t.batch,t.appid]})]);

export const atlasRecord=sqliteTable('atlas_record',{
  batch:text().notNull(),appid:integer().notNull(),detail:text().notNull(),card:text().notNull(),
  nameSort:text('name_sort').notNull(),search:text().notNull(),year:integer(),released:integer().notNull(),
  class:text().notNull(),model:integer().notNull(),failed:integer().notNull(),cover:integer().notNull(),screenshots:integer().notNull(),
  allPositive:integer('all_positive'),englishPositive:integer('en_positive'),exactReviews:integer('exact_reviews').notNull(),filters:text().notNull(),
},t=>[primaryKey({columns:[t.batch,t.appid]}),index('atlas_record_year').on(t.year,t.appid)]);

export const atlasCurrent=sqliteTable('atlas_current',{
  appid:integer().primaryKey(),batch:text().notNull(),
});
