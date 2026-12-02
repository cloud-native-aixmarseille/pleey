import { vi } from 'vitest';
import type { ThemeSelectionService } from '../../application/services/theme-selection-service.js';
import { ThemeFixtureFactory } from '../fixtures/theme-fixture-factory.js';
export class ThemeSelectionServiceMockFactory {
  create(): ThemeSelectionService {
    return {
      resolve: vi.fn().mockResolvedValue(new ThemeFixtureFactory().createDocument()),
    } as unknown as ThemeSelectionService;
  }
}
