import { Readable } from 'node:stream';
import { ApolloDriver } from '@nestjs/apollo';
import {
  Body,
  Controller,
  Get,
  type MiddlewareConsumer,
  Module,
  type NestModule,
  Post,
  StreamableFile,
} from '@nestjs/common';
import { Args, GraphQLModule, Mutation, Query, Resolver } from '@nestjs/graphql';
import { type NestNodeApplication, NodeAdapter } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import { authAccounts, users } from '@pleey/backend-database/schema';
import { type NativeAuthentication, NativePasswordService } from '@pleey/backend-identity/infrastructure';
import { IdentityMaintenanceFixture } from '@pleey/backend-identity/testing';
import { AllowAnonymous, AuthModule, Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { type FileUpload, GraphQLUpload, graphqlUploadExpress } from 'graphql-upload-minimal';
import { authenticationHttpOptions } from '../../../composition/authentication-http-options.js';
import { configureHttpSecurity } from '../../../composition/configure-http-security.js';

@Controller('qualification')
class QualificationController {
  @AllowAnonymous()
  @Post('json')
  json(@Body() body: { value: string }) {
    return { value: body.value };
  }

  @Get('private')
  private(@Session() session: UserSession<NativeAuthentication>) {
    return { userId: session.user.id };
  }

  @AllowAnonymous()
  @Get('stream')
  stream() {
    return new StreamableFile(Readable.from('native-stream'), { type: 'text/plain' });
  }
}

@Resolver()
class QualificationResolver {
  @Query(() => String)
  identity(@Session() session: UserSession<NativeAuthentication>) {
    return session.user.id;
  }
  @Mutation(() => String)
  async upload(@Args('file', { type: () => GraphQLUpload }) pending: Promise<FileUpload>) {
    const file = await pending;
    const chunks: Buffer[] = [];
    for await (const chunk of file.createReadStream()) chunks.push(Buffer.from(chunk));
    return Buffer.concat(chunks).toString('utf8');
  }
}

@Module({
  controllers: [QualificationController],
  providers: [QualificationResolver],
  imports: [
    GraphQLModule.forRoot({ driver: ApolloDriver, autoSchemaFile: true, resolvers: { Upload: GraphQLUpload } }),
  ],
})
class QualificationModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(graphqlUploadExpress({ maxFileSize: 1024, maxFiles: 1 })).forRoutes('graphql');
  }
}

export class NativeAuthHttpFixture {
  readonly identity = new IdentityMaintenanceFixture();
  application!: NestNodeApplication;

  async open(serverUrl?: string) {
    await this.identity.open(serverUrl);
    const auth = this.identity.configuredAuthentication();
    const module = await Test.createTestingModule({
      imports: [QualificationModule, AuthModule.forRoot(authenticationHttpOptions(auth))],
    }).compile();
    this.application = module.createNestApplication<NestNodeApplication>(new NodeAdapter({ trustProxy: false }), {
      bodyParser: false,
      logger: false,
    });
    configureHttpSecurity(this.application, ['http://localhost:3000']);
    await this.application.init();
    return this;
  }

  async close() {
    try {
      await this.application?.close();
    } finally {
      await this.identity.close();
    }
  }

  async registeredVenue() {
    const password = 'Synthetic-venue-password';
    const verifier = await new NativePasswordService().hash(password);
    const accounts = await this.identity.database
      .insert(users)
      .values(
        Array.from({ length: 200 }, (_, index) => ({
          username: `Venue ${index}`,
          email: `venue-${index}@example.test`,
        })),
      )
      .returning();
    await this.identity.database.insert(authAccounts).values(
      accounts.map((account) => ({
        userId: account.id,
        accountId: account.id,
        providerId: 'credential',
        password: verifier,
      })),
    );
    return accounts.map((account) => ({ email: account.email, password }));
  }
}
