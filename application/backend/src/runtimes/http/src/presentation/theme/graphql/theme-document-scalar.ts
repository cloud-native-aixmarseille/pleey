import { Inject } from '@nestjs/common';
import { type CustomScalar, Scalar } from '@nestjs/graphql';
import { ThemeDocumentValidator } from '@pleey/backend-themes/application';
import type { ThemeDocument } from '@pleey/domain/theme';
import { type ValueNode, valueFromASTUntyped } from 'graphql';
@Scalar('ThemeDocument', () => ThemeDocumentScalar)
export class ThemeDocumentScalar implements CustomScalar<unknown, ThemeDocument> {
  description = 'A validated, versioned token-theme document.';
  constructor(@Inject(ThemeDocumentValidator) private readonly validator: ThemeDocumentValidator) {}
  parseValue(value: unknown): ThemeDocument {
    return this.validator.parse(value);
  }
  serialize(value: unknown): ThemeDocument {
    return this.validator.parse(value);
  }
  parseLiteral(ast: ValueNode): ThemeDocument {
    return this.validator.parse(valueFromASTUntyped(ast));
  }
}
