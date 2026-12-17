import { realpath, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { FileStorageError, FileStorageErrorCode } from '../contracts/file-storage-error.js';
import { FileStorageProvider, type FileStorageSettings } from '../infrastructure/file-storage-settings.js';
import { OpenDalFileStorage } from '../infrastructure/open-dal-file-storage.js';

export async function createFileStorage(settings: FileStorageSettings): Promise<OpenDalFileStorage> {
  // Load the native binding only when a file capability is enabled.
  const { Operator, TimeoutLayer } = await import('opendal');
  const timeout = new TimeoutLayer();
  timeout.timeout = settings.timeoutMs;
  timeout.ioTimeout = settings.timeoutMs;
  const bounded = (service: string, options: Record<string, string>) =>
    new Operator(service, options).layer(timeout.build());
  try {
    switch (settings.provider) {
      case FileStorageProvider.FILESYSTEM: {
        // A missing mount must fail startup instead of creating an ephemeral replacement.
        const root = await realpath(settings.root);
        if (!(await stat(root)).isDirectory()) throw new TypeError('Storage root must be a persistent directory');
        // A temporary directory on the same volume lets OpenDAL abort writes before publication.
        const operator = bounded('fs', { root, atomic_write_dir: join(root, '.pleey-writes') });
        return new OpenDalFileStorage(operator, null, null, root);
      }
      case FileStorageProvider.S3: {
        const options = {
          bucket: settings.bucket,
          region: settings.region,
          access_key_id: settings.accessKeyId,
          secret_access_key: settings.secretAccessKey,
          enable_virtual_host_style: String(settings.virtualHostStyle),
          disable_config_load: 'true',
          disable_ec2_metadata: 'true',
        };
        const publicUrl = new URL(settings.publicEndpoint);
        if (settings.virtualHostStyle) publicUrl.hostname = `${settings.bucket}.${publicUrl.hostname}`;
        return new OpenDalFileStorage(
          bounded('s3', { ...options, endpoint: settings.endpoint }),
          bounded('s3', { ...options, endpoint: settings.publicEndpoint }),
          publicUrl.origin,
        );
      }
    }
  } catch {
    throw new FileStorageError(FileStorageErrorCode.UNAVAILABLE);
  }
}
