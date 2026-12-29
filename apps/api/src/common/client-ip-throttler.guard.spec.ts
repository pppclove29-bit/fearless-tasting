import { Controller, Get } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { Throttle, ThrottlerModule } from '@nestjs/throttler';
import { MODULE_METADATA } from '@nestjs/common/constants';
import request from 'supertest';
import { AppModule } from '../app.module';
import { ClientIpThrottlerGuard } from './client-ip-throttler.guard';

const LIMIT = 5;
const USER_A = '198.51.100.1';
const USER_B = '198.51.100.2';

@Controller()
class LoginController {
  @Get('login')
  @Throttle({ default: { ttl: 60000, limit: LIMIT } })
  login() {
    return 'ok';
  }
}

describe('ClientIpThrottlerGuard', () => {
  let app: INestApplication;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot({ throttlers: [{ ttl: 60000, limit: 120 }] })],
      controllers: [LoginController],
      providers: [{ provide: APP_GUARD, useClass: ClientIpThrottlerGuard }],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterEach(() => app.close());

  async function call(headers: Record<string, string>): Promise<number> {
    const res = await request(app.getHttpServer()).get('/login').set(headers);
    return res.status;
  }

  async function useUpLimit(headers: Record<string, string>) {
    for (let i = 0; i < LIMIT; i++) expect(await call(headers)).toBe(200);
  }

  it('같은 IP는 함께 세어 제한을 넘으면 429를 준다', async () => {
    await useUpLimit({ 'CF-Connecting-IP': USER_A });
    expect(await call({ 'CF-Connecting-IP': USER_A })).toBe(429);
  });

  it('한 이용자가 제한에 걸려도 다른 IP는 영향받지 않는다', async () => {
    await useUpLimit({ 'CF-Connecting-IP': USER_A });
    expect(await call({ 'CF-Connecting-IP': USER_A })).toBe(429);
    await useUpLimit({ 'CF-Connecting-IP': USER_B });
  });

  it.each(['X-Forwarded-For', 'True-Client-IP', 'X-Real-IP', 'Forwarded'])(
    '%s 를 바꿔 보내도 제한을 피하지 못한다',
    async (header) => {
      for (let i = 0; i < LIMIT; i++) {
        expect(await call({ 'CF-Connecting-IP': USER_A, [header]: `203.0.113.${i}` })).toBe(200);
      }
      expect(await call({ 'CF-Connecting-IP': USER_A, [header]: '203.0.113.99' })).toBe(429);
    },
  );

  it('CF-Connecting-IP 가 없으면 X-Forwarded-For 가 아니라 연결 주소로 센다', async () => {
    for (let i = 0; i < LIMIT; i++) {
      expect(await call({ 'X-Forwarded-For': `203.0.113.${i}` })).toBe(200);
    }
    expect(await call({ 'X-Forwarded-For': '203.0.113.99' })).toBe(429);
  });

  it('CF-Connecting-IP 가 IP 형식이 아니면 연결 주소로 센다', async () => {
    for (let i = 0; i < LIMIT; i++) {
      expect(await call({ 'CF-Connecting-IP': `not-an-ip-${i}` })).toBe(200);
    }
    expect(await call({ 'CF-Connecting-IP': `${USER_A}, ${USER_B}` })).toBe(429);
  });

  it('AppModule 이 이 가드를 전역으로 등록한다', () => {
    const providers: { provide?: string; useClass?: typeof ClientIpThrottlerGuard }[] =
      Reflect.getMetadata(MODULE_METADATA.PROVIDERS, AppModule);
    expect(providers.find((p) => p.provide === APP_GUARD)?.useClass).toBe(ClientIpThrottlerGuard);
  });
});
