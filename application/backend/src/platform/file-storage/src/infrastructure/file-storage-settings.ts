export enum FileStorageProvider {
  FILESYSTEM = 'filesystem',
  S3 = 's3',
}

type CommonSettings = { readonly timeoutMs: number };
export type FileStorageSettings = CommonSettings &
  (
    | { readonly provider: FileStorageProvider.FILESYSTEM; readonly root: string }
    | {
        readonly provider: FileStorageProvider.S3;
        readonly endpoint: string;
        readonly publicEndpoint: string;
        readonly region: string;
        readonly bucket: string;
        readonly accessKeyId: string;
        readonly secretAccessKey: string;
        readonly virtualHostStyle: boolean;
      }
  );
