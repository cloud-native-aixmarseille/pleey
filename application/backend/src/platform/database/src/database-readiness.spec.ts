import { describe, expect, it } from 'vitest';
import { DatabaseReadiness } from './database-readiness.js';
import { DatabaseReadinessFixture } from './test-utils/fixtures/unit/database-readiness.fixture.js';

describe('DatabaseReadiness', () => {
  it('retries a transient connection failure through the borrowed pool', async () => {
    // Arrange
    const fixture = new DatabaseReadinessFixture();
    fixture.query.mockRejectedValueOnce(Object.assign(new Error('unavailable'), { code: 'ECONNREFUSED' }));
    const readiness = new DatabaseReadiness(fixture.database, fixture.dependencies());
    // Act
    await readiness.wait({ timeoutMs: 10000, requireSchema: false });
    // Assert
    expect(fixture.query).toHaveBeenCalledTimes(2);
    expect(fixture.log.mock.calls.flat().join('\n')).toContain('code=ECONNREFUSED');
  });

  it('waits for the exact committed migration set and completed data initialization', async () => {
    // Arrange
    const fixture = new DatabaseReadinessFixture();
    fixture.query
      .mockResolvedValueOnce({ fields: [], rows: [{ ready: false, migrations: fixture.migrations }] })
      .mockResolvedValueOnce({
        fields: [],
        rows: [{ ready: true, migrations: [{ checksum: 'altered', createdAt: 1234 }] }],
      })
      .mockResolvedValueOnce({
        fields: [],
        rows: [{ ready: true, migrations: [...fixture.migrations, { checksum: 'newer', createdAt: 2345 }] }],
      })
      .mockResolvedValueOnce({ fields: [], rows: [{ ready: true, migrations: fixture.migrations }] });
    const readiness = new DatabaseReadiness(fixture.database, fixture.dependencies());
    // Act
    await readiness.wait({ timeoutMs: 10000, expectedMigrations: fixture.migrations });
    // Assert
    expect(fixture.query).toHaveBeenCalledTimes(4);
    expect(fixture.elapsed).toBe(6000);
  });

  it('rejects invalid credentials without logging connection details or driver messages', async () => {
    // Arrange
    const fixture = new DatabaseReadinessFixture();
    fixture.query.mockRejectedValue(
      Object.assign(new Error('postgresql://test:test-password@database/pleey'), { code: '28P01' }),
    );
    const readiness = new DatabaseReadiness(fixture.database, fixture.dependencies());
    // Act + Assert
    await expect(readiness.wait({ timeoutMs: 2500, requireSchema: false })).rejects.toThrow(
      'DATABASE_READINESS_TIMEOUT',
    );
    expect(fixture.elapsed).toBe(2500);
    expect(fixture.log.mock.calls.flat().join('\n')).not.toContain('test-password');
    expect(fixture.log.mock.calls.flat().join('\n')).toContain('code=28P01');
  });

  it('bounds a stalled query without starting another operation on the pool', async () => {
    // Arrange
    const fixture = new DatabaseReadinessFixture();
    fixture.query.mockImplementation(() => new Promise(() => {}));
    const readiness = new DatabaseReadiness(fixture.database, fixture.dependencies());
    // Act + Assert
    await expect(readiness.wait({ timeoutMs: 20, requireSchema: false })).rejects.toThrow('DATABASE_READINESS_TIMEOUT');
    expect(fixture.query).toHaveBeenCalledOnce();
  });

  it('cancels without starting another attempt', async () => {
    // Arrange
    const fixture = new DatabaseReadinessFixture();
    const controller = new AbortController();
    fixture.query.mockImplementation(() => {
      controller.abort();
      return Promise.resolve({ rows: [], fields: [] });
    });
    const readiness = new DatabaseReadiness(fixture.database, fixture.dependencies());
    // Act + Assert
    await expect(readiness.wait({ timeoutMs: 10000, requireSchema: false, signal: controller.signal })).rejects.toThrow(
      'DATABASE_READINESS_CANCELLED',
    );
    expect(fixture.query).toHaveBeenCalledOnce();
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY, 1.5])('rejects invalid timeout %s', async (timeoutMs) => {
    // Arrange
    const fixture = new DatabaseReadinessFixture();
    const readiness = new DatabaseReadiness(fixture.database, fixture.dependencies());
    // Act + Assert
    await expect(readiness.wait({ timeoutMs })).rejects.toThrow('DATABASE_READINESS_INVALID_ARGUMENTS');
    expect(fixture.query).not.toHaveBeenCalled();
  });
});
