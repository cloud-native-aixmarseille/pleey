import { PlayableContentValuePolicy } from '@pleey/domain/game';
import { describe, expect, it } from 'vitest';
import { PlayableItemEditorStateFixtureFactory } from '../../../../../test-utils/fixtures/playable-item-editor-state-fixture-factory';
import { PlayableItemEditorValidator } from './playable-item-editor-validator';

describe('PlayableItemEditorValidator', () => {
  it.each([
    { timeLimit: '', points: '10', expected: 'invalidTimeLimit' },
    { timeLimit: '20abc', points: '10', expected: 'invalidTimeLimit' },
    { timeLimit: '4', points: '10', expected: 'invalidTimeLimit' },
    { timeLimit: '5.5', points: '10', expected: 'invalidTimeLimit' },
    { timeLimit: '5', points: '', expected: 'invalidPoints' },
    { timeLimit: '5', points: '10abc', expected: 'invalidPoints' },
    { timeLimit: '5', points: '-1', expected: 'invalidPoints' },
  ])('blocks invalid numeric editor input $timeLimit/$points', ({ timeLimit, points, expected }) => {
    // Arrange
    const state = new PlayableItemEditorStateFixtureFactory().create({ timeLimit, points });
    const validator = new PlayableItemEditorValidator(new PlayableContentValuePolicy());
    // Act + Assert
    expect(validator.validate(state)).toContainEqual({ code: expected });
  });

  it('accepts an explicitly untimed question with zero points', () => {
    // Arrange
    const state = new PlayableItemEditorStateFixtureFactory().create({ timeLimit: null, points: '0' });
    const validator = new PlayableItemEditorValidator(new PlayableContentValuePolicy());
    // Act + Assert
    expect(validator.validate(state)).toEqual([]);
  });
});
