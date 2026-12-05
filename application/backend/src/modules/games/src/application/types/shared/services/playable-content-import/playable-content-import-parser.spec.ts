import { PlayableContentValuePolicy } from '@pleey/domain/game';
import { describe, expect, it } from 'vitest';
import { PlayableContentImportParserErrorCode } from '../../../../../domain/types/shared/errors/import-parser.error.js';
import { createPlayableContentImportSourceMock } from '../../../../../test-utils/mock-factories/playable-content-import-source.mock-factory.js';
import { CsvPlayableContentImportFormatParser } from './csv-playable-content-import-format-parser.js';
import { JsonPlayableContentImportFormatParser } from './json-playable-content-import-format-parser.js';
import { MarkdownPlayableContentImportFormatParser } from './markdown-playable-content-import-format-parser.js';
import { PlaintextPlayableContentImportFormatParser } from './plaintext-playable-content-import-format-parser.js';
import { PlayableContentImportParser } from './playable-content-import-parser.js';
import { PlayableContentImportParserContainer } from './playable-content-import-parser-container.js';
import { TrueFalseImportValueParser } from './true-false-import-value-parser.js';

describe('PlayableContentImportParser', () => {
  const trueFalseValues = new TrueFalseImportValueParser();
  const parser = new PlayableContentImportParser(
    new PlayableContentImportParserContainer(
      new CsvPlayableContentImportFormatParser(trueFalseValues),
      new JsonPlayableContentImportFormatParser(),
      new MarkdownPlayableContentImportFormatParser(),
      new PlaintextPlayableContentImportFormatParser(),
    ),
    trueFalseValues,
    new PlayableContentValuePolicy(),
  );

  it.each([
    [
      'quiz-import.json',
      JSON.stringify({
        questions: [
          {
            questionText: 'What color is the sky?',
            type: 'multiple',
            timeLimit: 20,
            points: 1000,
            answers: [
              { text: 'Blue', isCorrect: true },
              { text: 'Green', isCorrect: false },
            ],
          },
        ],
      }),
      { readAllCalls: 1, readLinesCalls: 0 },
    ],
    [
      'prediction-import.csv',
      ['prompt,correct,timeLimit,points,option1,option2,option3', 'Who wins?,1,25,500,Home,Away,Draw'].join('\n'),
      { readAllCalls: 0, readLinesCalls: 1 },
    ],
    [
      'quiz-import.md',
      [
        '# Import example',
        '',
        '## The Earth is round.',
        'Type: truefalse',
        'Time: 10',
        'Points: 300',
        '- [x] True',
        '- [ ] False',
      ].join('\n'),
      { readAllCalls: 0, readLinesCalls: 1 },
    ],
    [
      'prediction-import.txt',
      ['Prompt: Which team scores first?', 'Time: 30', 'Points: 250', '- [x] Home', '- [ ] Away'].join('\n'),
      { readAllCalls: 0, readLinesCalls: 1 },
    ],
  ])('parses supported import formats from %s', async (fileName, content, expectedConsumption) => {
    const source = createPlayableContentImportSourceMock(fileName, content);
    const result = await parser.parse(source);

    expect(result).toHaveLength(1);
    expect(result[0]?.text.length).toBeGreaterThan(0);
    expect(result[0]?.options.length).toBeGreaterThanOrEqual(2);
    expect(source.readAll).toHaveBeenCalledTimes(expectedConsumption.readAllCalls);
    expect(source.readLines).toHaveBeenCalledTimes(expectedConsumption.readLinesCalls);
  });

  it('falls back to buffered format detection for extensionless imports', async () => {
    // Arrange
    const source = createPlayableContentImportSourceMock(
      'prediction-import',
      ['Prompt: Which team scores first?', 'Time: 30', 'Points: 250', '- [x] Home', '- [ ] Away'].join('\n'),
    );

    // Act
    const result = await parser.parse(source);

    // Assert
    expect(result).toHaveLength(1);
    expect(source.readAll).toHaveBeenCalledTimes(1);
    expect(source.readLines).toHaveBeenCalledTimes(0);
  });

  it('parses markdown quiz imports that use headings, metadata, and checklist answers', async () => {
    // Arrange
    const source = createPlayableContentImportSourceMock(
      'pleey-quiz-import.md',
      [
        '# BuildKit Powers - Quiz Pleey',
        '',
        '## What is BuildKit, really?',
        '',
        'Time: 20',
        'Points: 1000',
        '',
        '- [ ] A flag to speed up `docker build`',
        '- [x] The modern build engine behind Docker and Buildx',
        '- [ ] A replacement for Dockerfile',
        '- [ ] Only a multi-arch tool',
        '',
        '## My cache is useless in CI',
        '',
        'Time: 20',
        'Points: 1000',
        '',
        '- [ ] Just add `--cache-from` and hope for the best',
        '- [ ] Layer cache plus `--cache-from` is enough for `npm`, `pip`, `go`, and `cargo`',
        '- [x] Build cache and dependency cache need different handling',
        '- [ ] On an ephemeral runner, there is nothing you can do anyway',
      ].join('\n'),
    );

    // Act
    const result = await parser.parse(source);

    // Assert
    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({
      points: 1000,
      text: 'What is BuildKit, really?',
      timeLimit: 20,
    });
    expect(result[0]?.options).toHaveLength(4);
    expect(result[0]?.options.filter((option) => option.isCorrect)).toHaveLength(1);
  });

  it('rejects unsupported file extensions', async () => {
    // Arrange + Act + Assert
    await expect(
      parser.parse(createPlayableContentImportSourceMock('quiz-import.docx', 'Question: Example')),
    ).rejects.toThrow(PlayableContentImportParserErrorCode.UNSUPPORTED_FORMAT);
  });

  it.each([
    ['quiz-import.md', '## Question\nType: truefalse\n- [x] Vrai\n- [ ] Faux', true],
    ['quiz-import.txt', 'Question: Example\nType: truefalse\n- [x] Faux\n- [ ] Vrai', false],
    ['quiz-import.md', '## Question\n- [x]  vRaI  \n- [ ]  fAuX  ', true],
    ['quiz-import.md', '## Question\nType: truefalse\n- [x] False\n- [ ] Vrai', false],
    [
      'quiz-import.json',
      JSON.stringify({
        questions: [{ question: 'Example', answers: [{ text: 'Faux', isCorrect: true }, { text: 'Vrai' }] }],
      }),
      false,
    ],
    ['quiz-import.csv', 'question,type,correct,option1,option2\nExample,truefalse,vrai,Vrai,Faux', true],
    ['quiz-import.csv', 'question,type,correct,option1,option2\nExample,truefalse, FAUX ,Faux,Vrai', false],
    ['quiz-import.csv', 'question,correct,option1,option2\nExample,true,Faux,Vrai', true],
    ['quiz-import.csv', 'question,correct,option1,option2\nExample,faux,True,Faux', false],
    ['quiz-import.csv', 'question,type,correct\nExample,truefalse,Vrai', true],
  ])('normalizes translated true/false options in %s (%s)', async (fileName, content, trueIsCorrect) => {
    // Arrange
    const source = createPlayableContentImportSourceMock(fileName, content);

    // Act
    const result = await parser.parse(source);

    // Assert
    expect(result).toMatchObject([
      {
        kind: 'truefalse',
        options: [
          { text: 'True', position: 0, isCorrect: trueIsCorrect },
          { text: 'False', position: 1, isCorrect: !trueIsCorrect },
        ],
      },
    ]);
  });

  it.each(['Vrai\n- [ ] True', 'Faux\n- [ ] False', 'Vrai\n- [ ] Unknown'])(
    'rejects invalid true/false pairs: %s',
    async (options) => {
      // Arrange
      const source = createPlayableContentImportSourceMock(
        'quiz-import.md',
        `## Question\nType: truefalse\n- [x] ${options}`,
      );

      // Act + Assert
      await expect(parser.parse(source)).rejects.toMatchObject({
        context: { reason: 'invalidTrueFalseOptions' },
      });
    },
  );

  it('preserves translated labels for explicit multiple-choice questions', async () => {
    // Arrange
    const source = createPlayableContentImportSourceMock(
      'quiz-import.md',
      '## Question\nType: multiple\n- [x] Vrai\n- [ ] Faux',
    );

    // Act
    const result = await parser.parse(source);

    // Assert
    expect(result).toMatchObject([
      {
        kind: 'multiple',
        options: [
          { text: 'Vrai', position: 0, isCorrect: true },
          { text: 'Faux', position: 1, isCorrect: false },
        ],
      },
    ]);
  });

  it.each([
    ['true', true],
    ['t', true],
    ['yes', true],
    ['y', true],
    ['1', true],
    ['false', false],
    ['f', false],
    ['no', false],
    ['n', false],
    ['0', false],
    ['2', false],
  ])('preserves the existing CSV correct-answer alias %s', async (correctValue, trueIsCorrect) => {
    // Arrange
    const source = createPlayableContentImportSourceMock(
      'quiz-import.csv',
      `question,type,correct\nExample,truefalse,${correctValue}`,
    );

    // Act
    const result = await parser.parse(source);

    // Assert
    expect(result[0]?.options).toEqual([
      { text: 'True', position: 0, isCorrect: trueIsCorrect },
      { text: 'False', position: 1, isCorrect: !trueIsCorrect },
    ]);
  });
  it.each([
    { timeLimit: null, points: 0 },
    { timeLimit: 5, points: 0 },
    { timeLimit: 20, points: 1000 },
  ])('preserves explicit authored values %j', async (values) => {
    // Arrange
    const source = createPlayableContentImportSourceMock(
      'quiz.json',
      JSON.stringify([{ question: 'Example', ...values, answers: [{ text: 'Yes', isCorrect: true }, { text: 'No' }] }]),
    );
    // Act + Assert
    expect(await parser.parse(source)).toMatchObject([values]);
  });

  it.each([
    { timeLimit: 0 },
    { timeLimit: 4 },
    { timeLimit: 5.5 },
    { timeLimit: '20abc' },
    { timeLimit: {} },
    { timeLimit: '' },
    { points: null },
    { points: -1 },
    { points: 1.5 },
    { points: '100abc' },
    { points: 2_147_483_648 },
  ])('rejects invalid authored values with the failed item location: %j', async (values) => {
    // Arrange
    const source = createPlayableContentImportSourceMock(
      'quiz.json',
      JSON.stringify([{ question: 'Example', ...values, answers: [{ text: 'Yes', isCorrect: true }, { text: 'No' }] }]),
    );
    // Act + Assert
    await expect(parser.parse(source)).rejects.toMatchObject({
      context: { itemIndex: 0, reason: 'invalidAuthoredValues' },
    });
  });

  it.each([
    ['quiz.csv', 'question,correct,option1,option2,timeLimit,points\nExample,1,Yes,No,null,0'],
    ['quiz.txt', 'Question: Example\nTime: null\nPoints: 0\n- [x] Yes\n- [ ] No'],
    ['quiz.md', '## Example\nTime: null\nPoints: 0\n- [x] Yes\n- [ ] No'],
  ])('accepts explicit untimed text metadata in %s', async (fileName, content) => {
    // Arrange + Act + Assert
    expect(await parser.parse(createPlayableContentImportSourceMock(fileName, content))).toMatchObject([
      { timeLimit: null, points: 0 },
    ]);
  });

  it.each([
    ['quiz.csv', 'question,correct,option1,option2,timeLimit\nExample,1,Yes,No,20abc'],
    ['quiz.txt', 'Question: Example\nTime: 20abc\n- [x] Yes\n- [ ] No'],
    ['quiz.md', '## Example\nPoints: null\n- [x] Yes\n- [ ] No'],
  ])('rejects malformed or null score metadata in %s', async (fileName, content) => {
    // Arrange + Act + Assert
    await expect(parser.parse(createPlayableContentImportSourceMock(fileName, content))).rejects.toMatchObject({
      context: { itemIndex: 0, reason: 'invalidAuthoredValues' },
    });
  });
});
