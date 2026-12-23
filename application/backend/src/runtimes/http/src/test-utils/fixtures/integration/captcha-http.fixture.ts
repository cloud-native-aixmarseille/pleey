import { NodeAdapter } from '@nestjs/platform-node';
import { CapabilitiesProvider } from '@pleey/backend-capabilities/contracts';
import { createStartupCapabilitiesFixture } from '@pleey/backend-capabilities/testing';
import { Capability } from '@pleey/domain/capabilities';
import 'reflect-metadata';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { CaptchaPortProvider } from '@pleey/backend-identity/application';
import { CaptchaFixture } from '@pleey/backend-identity/testing';
import request from 'supertest';
import { CaptchaController } from '../../../presentation/identity/http/captcha-controller.js';

export class CaptchaHttpFixture extends CaptchaFixture {
  private app?: INestApplication;

  async start(trustedProxyCidrs: string[] = []): Promise<void> {
    const module = await Test.createTestingModule({
      controllers: [CaptchaController],
      providers: [
        { provide: CaptchaPortProvider, useValue: this.adapter },
        {
          provide: CapabilitiesProvider,
          useValue: createStartupCapabilitiesFixture({ [Capability.CAPTCHA]: true }),
        },
      ],
    }).compile();
    this.app = module.createNestApplication(new NodeAdapter({ trustProxy: trustedProxyCidrs }), { logger: false });
    this.app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await this.app.init();
  }

  post(path: string) {
    return request(this.app?.getHttpServer()).post(`/api/identity/captcha/${path}`);
  }

  async stop(): Promise<void> {
    await this.app?.close();
  }
}
