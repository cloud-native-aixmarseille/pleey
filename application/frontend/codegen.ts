import type { CodegenConfig } from '@graphql-codegen/cli';

const schemaSource = process.env.CODEGEN_SCHEMA ?? '@pleey/backend-http/runtime';

const config: CodegenConfig = {
  schema: schemaSource,
  documents: ['src/infrastructure/**/graphql/operations/**/*.graphql'],
  generates: {
    'src/infrastructure/graphql/generated/graphql.ts': {
      plugins: ['typescript-operations', 'typed-document-node'],
      config: {
        enumType: 'native',
        scalars: {
          DateTime: 'string',
          ThemeDocument: 'unknown',
          Upload: 'File',
        },
        useTypeImports: true,
      },
    },
  },
  ignoreNoDocuments: false,
};

export default config;
