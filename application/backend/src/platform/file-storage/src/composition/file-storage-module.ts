import { type DynamicModule, Module } from '@nestjs/common';
import { FileStorage } from '../contracts/file-storage.js';
import { FileStorageError, FileStorageErrorCode } from '../contracts/file-storage-error.js';
import { DrizzleFileStaging } from '../infrastructure/drizzle-file-staging.js';
import type { FileStorageSettings } from '../infrastructure/file-storage-settings.js';
import { createFileStorage } from './create-file-storage.js';

@Module({})
export class FileStorageModule {
  static register(settings: FileStorageSettings | null): DynamicModule {
    const unavailable = (): never => {
      throw new FileStorageError(FileStorageErrorCode.UNAVAILABLE);
    };
    return {
      module: FileStorageModule,
      global: true,
      providers: [
        {
          provide: FileStorage,
          useFactory: (): Promise<FileStorage> | FileStorage =>
            settings
              ? createFileStorage(settings)
              : {
                  create: unavailable,
                  stat: unavailable,
                  delete: unavailable,
                  grant: unavailable,
                  read: unavailable,
                },
        },
        DrizzleFileStaging,
      ],
      exports: [FileStorage, DrizzleFileStaging],
    };
  }
}
