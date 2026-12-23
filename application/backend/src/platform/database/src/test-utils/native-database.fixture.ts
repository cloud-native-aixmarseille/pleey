import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DrizzleModule, getDrizzleToken } from '@nestjs/drizzle';
import { Test, type TestingModule } from '@nestjs/testing';
import { sql } from 'drizzle-orm';
import { drizzle as pglite } from 'drizzle-orm/pglite';
import { Pool } from 'pg';
import { v7 as uuidv7 } from 'uuid';
import type { DatabaseConfiguration, PostgresDatabase } from '../database.js';
import { registerDatabase } from '../database-module.js';
import * as relations from '../relations.js';
import * as tables from '../schema.js';
import schemaCompatibility from '../schema-compatibility.json';
import type { EmbeddedDatabase, TestDatabase } from './test-database.js';

/** Each integration fixture owns a fresh database, never an application's tables. */
export class NativeDatabaseFixture {
  private module?: TestingModule;
  private administration?: Pool;
  private readonly databaseName = `pleey_test_${uuidv7().replaceAll('-', '')}`;

  async open(serverUrl: string, schema?: 'current' | 'empty', maxConnections?: number): Promise<PostgresDatabase>;
  async open(serverUrl?: string, schema?: 'current' | 'empty', maxConnections?: number): Promise<TestDatabase>;
  async open(serverUrl?: string, schema: 'current' | 'empty' = 'current', maxConnections = 2): Promise<TestDatabase> {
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
      if (schema === 'current') await this.initializeSchema(database);
      return database;
    } catch (error) {
      await this.close();
      throw error;
    }
  }

  /** Current fixtures never execute historical release conversions. */
  protected async initializeSchema(database: TestDatabase): Promise<void> {
    const statements = await readFile(join(__dirname, 'current-schema.sql'), 'utf8');
    if ('exec' in database.$client) await database.$client.exec(statements);
    else await database.$client.query(statements);
    await database.execute(sql`CREATE SCHEMA drizzle`);
    await database.execute(
      sql`CREATE TABLE drizzle.__drizzle_migrations (id SERIAL PRIMARY KEY, hash TEXT NOT NULL, created_at BIGINT)`,
    );
    for (const migration of schemaCompatibility) {
      await database.execute(
        sql`INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES (${migration.checksum}, ${migration.createdAt})`,
      );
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
