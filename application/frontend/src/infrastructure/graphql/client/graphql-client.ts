import {
  ApolloClient,
  CombinedGraphQLErrors,
  type DocumentNode,
  gql,
  InMemoryCache,
  type OperationVariables,
  ServerError,
  type TypedDocumentNode,
} from '@apollo/client';
import { canonicalStringify, print } from '@apollo/client/utilities';
import UploadHttpLink from 'apollo-upload-client/UploadHttpLink.mjs';
import { inject, injectable } from 'inversify';
import { AuthError } from '../../../domains/identity/errors/auth-error';
import { AUTH_ERROR_DEFINITIONS, AuthErrorCode } from '../../../domains/identity/errors/auth-error-code';
import { GenericAuthError } from '../../../domains/identity/errors/generic-auth-error';
import {
  createDomainError,
  type DomainError,
  type DomainErrorDefinition,
  isDomainError,
} from '../../../domains/shared/errors/domain-error';
import { GRAPHQL_URL } from '../../config/api';
import { NativeAuthenticationClient } from '../../identity/native-authentication-client';

type GraphQLErrorPayload = {
  readonly message?: string;
  readonly extensions?: {
    readonly code?: string;
    readonly originalError?: { readonly message?: string | string[]; readonly error?: string };
  };
};
type GraphqlOperationDocument<TData, TVariables extends OperationVariables> =
  | string
  | DocumentNode
  | TypedDocumentNode<TData, TVariables>;

@injectable()
export class GraphqlClient {
  private readonly client = new ApolloClient({
    queryDeduplication: false,
    cache: new InMemoryCache(),
    link: new UploadHttpLink({
      uri: GRAPHQL_URL,
      credentials: 'include',
      headers: { 'apollo-require-preflight': 'true' },
    }),
  });
  private readonly pendingQueries = new Map<string, Promise<unknown>>();

  constructor(@inject(NativeAuthenticationClient) private readonly authentication: NativeAuthenticationClient) {}

  async request<TData, TVariables extends OperationVariables = OperationVariables>(
    operation: GraphqlOperationDocument<TData, TVariables>,
    variables?: TVariables,
    options: { readonly signal?: AbortSignal } = {},
  ): Promise<TData> {
    const document = typeof operation === 'string' ? gql(operation) : operation;
    const definition = document.definitions.find((node) => node.kind === 'OperationDefinition');
    const mutation = definition?.kind === 'OperationDefinition' && definition.operation === 'mutation';
    const sessionKey = this.authentication.sessionKey;
    const operationName = definition?.name?.value ?? null;
    const resolvedVariables = (variables ?? {}) as TVariables;
    const execute = async (): Promise<TData> => {
      try {
        const result = mutation
          ? await this.client.mutate<TData, TVariables>({
              mutation: document,
              variables: resolvedVariables,
              fetchPolicy: 'no-cache',
              context: options.signal ? { fetchOptions: { signal: options.signal } } : undefined,
            })
          : await this.client.query<TData, TVariables>({
              query: document,
              variables: resolvedVariables,
              fetchPolicy: 'no-cache',
              context: options.signal ? { fetchOptions: { signal: options.signal } } : undefined,
            });
        if (sessionKey !== this.authentication.sessionKey)
          throw new AuthError(AuthErrorCode.SESSION_CHANGED, { operationName });
        if (!result.data) throw new GenericAuthError({ operationName });
        return result.data;
      } catch (error) {
        if (sessionKey !== this.authentication.sessionKey)
          throw new AuthError(AuthErrorCode.SESSION_CHANGED, { operationName });
        if (isDomainError(error)) throw error;
        const normalized = this.normalizeApolloError(error);
        if (normalized.code === '401' || normalized.code === 'UNAUTHENTICATED') {
          // Revalidate native identity; never replay a possibly committed management mutation.
          await this.authentication.check().catch(() => {});
        }
        throw createDomainError(
          {
            code: normalized.code ?? normalized.message,
            message: normalized.message,
            messageKey: normalized.code ?? normalized.message,
          },
          { operationName, operationType: mutation ? 'mutation' : 'query' },
        );
      }
    };
    if (mutation || options.signal) return execute();
    const key = canonicalStringify([sessionKey, print(document), resolvedVariables]);
    const pending = this.pendingQueries.get(key);
    if (pending) return pending as Promise<TData>;
    const request = execute();
    this.pendingQueries.set(key, request);
    try {
      return await request;
    } finally {
      if (this.pendingQueries.get(key) === request) this.pendingQueries.delete(key);
    }
  }

  resolveDomainError<TCode extends string>(
    error: unknown,
    fallback: DomainErrorDefinition<TCode>,
    context?: Record<string, unknown>,
  ): DomainError<TCode | string> {
    return isDomainError(error)
      ? error
      : createDomainError(
          { ...fallback, ...(error instanceof Error && error.message ? { message: error.message } : {}) },
          context,
        );
  }

  private resolveGraphqlErrorMessage(error: GraphQLErrorPayload): string {
    const original = error.extensions?.originalError?.message;

    if (Array.isArray(original) && typeof original[0] === 'string') {
      return original[0];
    }

    if (typeof original === 'string') {
      return original;
    }

    if (typeof error.extensions?.originalError?.error === 'string') {
      return error.extensions.originalError.error;
    }

    if (typeof error.message === 'string' && error.message.length > 0) {
      return error.message;
    }

    return AUTH_ERROR_DEFINITIONS[AuthErrorCode.GENERIC].message;
  }

  private normalizeApolloError(error: unknown): {
    message: string;
    code?: string;
  } {
    if (CombinedGraphQLErrors.is(error)) {
      const firstError = error.errors[0];
      const code = typeof firstError?.extensions?.code === 'string' ? firstError.extensions.code : undefined;

      const message = firstError
        ? this.resolveGraphqlErrorMessage({
            message: firstError.message,
            extensions: {
              code,
              originalError:
                typeof firstError.extensions?.originalError === 'object'
                  ? (firstError.extensions.originalError as {
                      message?: string | string[];
                      error?: string;
                    })
                  : undefined,
            },
          })
        : AuthErrorCode.GENERIC;

      return { message, code };
    }

    if (ServerError.is(error)) {
      return {
        message:
          error.statusCode === 401
            ? AUTH_ERROR_DEFINITIONS[AuthErrorCode.UNAUTHORIZED].message
            : AUTH_ERROR_DEFINITIONS[AuthErrorCode.GENERIC].message,
        code: String(error.statusCode),
      };
    }

    if (isDomainError(error)) {
      return { code: error.code, message: error.message };
    }

    if (error instanceof Error && error.message.length > 0) {
      return { message: error.message };
    }

    return { message: AUTH_ERROR_DEFINITIONS[AuthErrorCode.GENERIC].message };
  }
}
