export interface WorkerMailConfiguration {
  readonly frontendUrl: string;
  readonly from: string;
  readonly smtp: {
    readonly host: string;
    readonly port: number;
    readonly secure: boolean;
    readonly requireTls: boolean;
    readonly user?: string;
    readonly password?: string;
  };
}

export const WorkerMailConfigurationProvider = Symbol('WorkerMailConfiguration');
