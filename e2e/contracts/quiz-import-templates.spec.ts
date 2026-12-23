import "reflect-metadata";
import {
  CsvPlayableContentImportFormatParser,
  JsonPlayableContentImportFormatParser,
  MarkdownPlayableContentImportFormatParser,
  PlaintextPlayableContentImportFormatParser,
  PlayableContentImportParser,
  PlayableContentImportParserContainer,
  QuizImportQuestionMapper,
  TrueFalseImportValueParser,
} from "@pleey/backend-games/application";
import { SelectableOptionPolicy } from "@pleey/backend-games/domain";
import { PlayableContentValuePolicy } from "@pleey/domain/game";
import {
  DEFAULT_PLAYABLE_CONTENT_IMPORT_EXAMPLE_FORMATS,
  QuizQuestionImportExampleFactory,
  TranslationResourceComposer,
} from "@pleey/frontend-web/testing/imports";
import { describe, expect, it } from "vitest";

describe.each(Object.entries(new TranslationResourceComposer().compose()))(
  "Quiz templates for %s",
  (language, resource) => {
    it.each(DEFAULT_PLAYABLE_CONTENT_IMPORT_EXAMPLE_FORMATS)("imports the generated %s template", async (format) => {
      // Arrange
      const factory = new QuizQuestionImportExampleFactory({
        currentLanguage: language,
        changeLanguage: () => {},
        t: (key) => {
          const value = key.split(".").reduce<unknown>((record, part) => {
            return (record as Record<string, unknown>)[part];
          }, resource.translation);
          if (typeof value !== "string") {
            throw new Error(`Missing translation for ${language}: ${key}`);
          }
          return value;
        },
      });
      const file = factory.create(format);
      const trueFalseValues = new TrueFalseImportValueParser();
      const mapper = new QuizImportQuestionMapper(
        new PlayableContentImportParser(
          new PlayableContentImportParserContainer(
            new CsvPlayableContentImportFormatParser(trueFalseValues),
            new JsonPlayableContentImportFormatParser(),
            new MarkdownPlayableContentImportFormatParser(),
            new PlaintextPlayableContentImportFormatParser(),
          ),
          trueFalseValues,
          new PlayableContentValuePolicy(),
        ),
        new SelectableOptionPolicy(),
      );

      // Act
      const questions = await mapper.map({
        fileName: file.fileName,
        async readAll() {
          return file.content;
        },
        async *readLines() {
          yield* file.content.split(/\r?\n/u);
        },
      });

      // Assert
      expect(questions).toMatchObject([
        { type: "multiple", answers: [{ isCorrect: true }, { isCorrect: false }, { isCorrect: false }] },
        {
          type: "truefalse",
          answers: [
            { text: "True", position: 0, isCorrect: true },
            { text: "False", position: 1, isCorrect: false },
          ],
        },
      ]);
    });
  },
);
