import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DrizzleModule, getDrizzleToken } from '@nestjs/drizzle';
import { Test, type TestingModule } from '@nestjs/testing';
import { sql } from 'drizzle-orm';
import { migrate as migratePostgres } from 'drizzle-orm/node-postgres/migrator';
import { drizzle as pglite } from 'drizzle-orm/pglite';
import { migrate as migrateEmbedded } from 'drizzle-orm/pglite/migrator';
import { Pool } from 'pg';
import { v7 as uuidv7 } from 'uuid';
import type { DatabaseConfiguration, PostgresDatabase } from '../database.js';
import { registerDatabase } from '../database-module.js';
import { readPreviousMigrationCatalog } from '../migration-catalog.js';
import * as relations from '../relations.js';
import * as tables from '../schema.js';
import type { EmbeddedDatabase, TestDatabase } from './test-database.js';

/** Each integration fixture owns a fresh database, never an application's tables. */
export class NativeDatabaseFixture {
  private module?: TestingModule;
  private administration?: Pool;
  private readonly databaseName = `pleey_test_${uuidv7().replaceAll('-', '')}`;

  async open(
    serverUrl: string,
    schema?: 'current' | 'previous' | 'empty',
    maxConnections?: number,
  ): Promise<PostgresDatabase>;
  async open(
    serverUrl?: string,
    schema?: 'current' | 'previous' | 'empty',
    maxConnections?: number,
  ): Promise<TestDatabase>;
  async open(
    serverUrl?: string,
    schema: 'current' | 'previous' | 'empty' = 'current',
    maxConnections = 2,
  ): Promise<TestDatabase> {
    let configuration: DatabaseConfiguration | undefined;
    if (serverUrl) {
      this.administration = new Pool({ connectionString: serverUrl, max: 1 });
      await this.administration.query(`CREATE DATABASE "${this.databaseName}"`);
      const uri = new URL(serverUrl);
      uri.pathname = `/${this.databaseName}`;
      configuration = {
        connectionString: uri.toString(),
        maxConnections,
        connectionTimeoutMs: 5000,
        statementTimeoutMs: 5000,
      };
    }
    try {
      const registration = configuration
        ? registerDatabase(configuration)
        : DrizzleModule.forRootAsync({
            useFactory: () => ({
              db: pglite({ connection: { dataDir: 'memory://' }, schema: { ...tables, ...relations } }),
            }),
          });
      this.module = await Test.createTestingModule({ imports: [registration] }).compile();
      await this.module.init();
      const database = this.module.get<PostgresDatabase | EmbeddedDatabase>(getDrizzleToken());
      if (schema === 'previous') {
        // Execute the unchanged shipped SQL and preserve its checksums, exactly as an existing installation did.
        for (const migration of readPreviousMigrationCatalog()) {
          const statements = await readFile(
            join(__dirname, '../../previous-migrations', migration.name, 'migration.sql'),
            'utf8',
          );
          if (configuration) {
            await this.module.get<PostgresDatabase>(getDrizzleToken()).$client.query(statements);
          } else {
            await this.module.get<EmbeddedDatabase>(getDrizzleToken()).$client.exec(statements);
          }
        }
        await database.execute(
          sql`CREATE TABLE _prisma_migrations (migration_name TEXT, checksum TEXT, finished_at TIMESTAMPTZ, rolled_back_at TIMESTAMPTZ)`,
        );
        for (const migration of readPreviousMigrationCatalog()) {
          await database.execute(
            sql`INSERT INTO _prisma_migrations VALUES (${migration.name}, ${migration.checksum}, now(), NULL)`,
          );
        }
      } else if (schema === 'current') {
        const options = { migrationsFolder: join(__dirname, '../../drizzle') };
        if (configuration) {
          await migratePostgres(this.module.get<PostgresDatabase>(getDrizzleToken()), options);
        } else {
          await migrateEmbedded(this.module.get<EmbeddedDatabase>(getDrizzleToken()), options);
        }
      }
      return database;
    } catch (error) {
      await this.close();
      throw error;
    }
  }

  async close(): Promise<void> {
    try {
      await this.module?.close();
    } finally {
      if (this.administration) {
        try {
          await this.administration.query(`DROP DATABASE IF EXISTS "${this.databaseName}"`);
        } finally {
          await this.administration.end();
          this.administration = undefined;
        }
      }
    }
  }
}
