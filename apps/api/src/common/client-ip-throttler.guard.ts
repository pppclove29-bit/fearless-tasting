import { isIP } from 'node:net';
import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';

/**
 * 요청 수를 이용자 IP별로 센다.
 *
 * 운영에서는 Render의 Cloudflare와 로드밸런서를 거쳐 들어오므로 req.ip 는 프록시 주소다.
 * 이용자 IP는 Cloudflare가 넣어 주는 CF-Connecting-IP 에서 읽는다. 이용자가 이 헤더를 직접
 * 넣어 보내면 Cloudflare가 403(error 1000)으로 막아 여기까지 오지 못한다.
 *
 * X-Forwarded-For 는 쓰지 않는다. 이용자가 보낸 값 뒤에 덧붙는 방식이라 앞쪽 값은 위조할 수 있고,
 * Render가 프록시 단계 수를 문서로 보장하지 않아 `trust proxy` 숫자도 정할 수 없다.
 *
 * 헤더가 없거나 IP가 아니면(로컬 개발 등) 연결 주소로 센다.
 */
@Injectable()
export class ClientIpThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Request): Promise<string> {
    const clientIp = req.headers['cf-connecting-ip'];
    if (typeof clientIp === 'string' && isIP(clientIp)) return clientIp;
    return req.ip ?? 'unknown';
  }
}
