import { BadRequestException, NotFoundException } from '@nestjs/common';
import { RoomsService } from './rooms.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { FcmService } from '../fcm/fcm.service';
import type { StorageService } from '../storage/storage.service';
import type { CategoriesService } from '../categories/categories.service';

function setup() {
  const read = {
    roomRestaurant: { findUnique: jest.fn().mockResolvedValue({ id: 'rest1', roomId: 'room1', name: '을밀대' }) },
  };
  const write = {
    roomVisit: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({ createdBy: null }) },
    roomMember: { count: jest.fn() },
    roomRestaurant: { count: jest.fn() },
    $transaction: jest.fn().mockResolvedValue({ poll: { id: 'poll1' }, recipientIds: [] }),
  };
  const prisma: PrismaService = { read, write } as never;
  const service = new RoomsService(
    prisma,
    {} as FcmService,
    {} as StorageService,
    {} as CategoriesService,
  );
  return { service, write };
}

const VISIT = {
  visitedAt: new Date('2026-12-28'),
  restaurant: {
    id: 'rest1',
    name: '을밀대',
    category: '냉면',
    room: { name: '우리 맛집', inviteCode: 'abcd1234', _count: { members: 2 } },
  },
  reviews: [{ userId: 'me', rating: 4, user: { nickname: '형준' } }],
};

describe('RoomsService.getVisitScores', () => {
  it('내 점수를 남기기 전에는 다른 사람의 점수와 이름을 내려주지 않는다', async () => {
    const { service, write } = setup();
    write.roomVisit.findFirst.mockResolvedValue(VISIT);
    const result = await service.getVisitScores('room1', 'v1', 'friend');
    expect(result).toMatchObject({ myRating: null, scoredCount: 1, scores: [] });
    expect(JSON.stringify(result)).not.toContain('형준');
  });

  it('내 점수를 남겼으면 모두 보여준다', async () => {
    const { service, write } = setup();
    write.roomVisit.findFirst.mockResolvedValue({
      ...VISIT,
      reviews: [...VISIT.reviews, { userId: 'friend', rating: 5, user: { nickname: '민지' } }],
    });
    const result = await service.getVisitScores('room1', 'v1', 'friend');
    expect(result.myRating).toBe(5);
    expect(result.scores).toEqual([
      { nickname: '형준', rating: 4, isMe: false },
      { nickname: '민지', rating: 5, isMe: true },
    ]);
  });

  it('다른 방의 방문이면 404', async () => {
    const { service, write } = setup();
    await expect(service.getVisitScores('room1', 'v9', 'me')).rejects.toBeInstanceOf(NotFoundException);
    expect(write.roomVisit.findFirst.mock.calls[0][0].where).toEqual({ id: 'v9', restaurant: { roomId: 'room1' } });
  });
});

describe('방 밖의 식당·사용자 연결 차단', () => {
  it('방 멤버가 아닌 사람을 함께 간 사람으로 넣으면 400이고 저장하지 않는다', async () => {
    const { service, write } = setup();
    write.roomMember.count.mockResolvedValue(1);
    await expect(
      service.createVisit('room1', 'rest1', 'me', '2026-12-28', undefined, undefined, false, ['me', 'stranger']),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(write.roomVisit.create).not.toHaveBeenCalled();
  });

  it('같은 멤버를 두 번 보내도 한 번만 저장한다', async () => {
    const { service, write } = setup();
    write.roomMember.count.mockResolvedValue(1);
    await service.createVisit('room1', 'rest1', 'me', '2026-12-28', undefined, undefined, false, ['a', 'a']);
    expect(write.roomVisit.create.mock.calls[0][0].data.participants).toEqual({ create: [{ userId: 'a' }] });
  });

  it('다른 방의 식당은 투표 선택지로 넣을 수 없다', async () => {
    const { service, write } = setup();
    write.roomRestaurant.count.mockResolvedValue(1);
    const options = [
      { label: 'A', restaurantId: 'rest1' },
      { label: 'B', restaurantId: 'other-room' },
    ];
    await expect(service.createPoll('room1', 'me', '뭐 먹지', options)).rejects.toBeInstanceOf(BadRequestException);
    expect(write.$transaction).not.toHaveBeenCalled();
  });

  it('직접 적은 선택지만 있으면 그대로 만든다', async () => {
    const { service, write } = setup();
    await service.createPoll('room1', 'me', '뭐 먹지', [{ label: 'A' }, { label: 'B' }]);
    expect(write.roomRestaurant.count).not.toHaveBeenCalled();
    expect(write.$transaction).toHaveBeenCalled();
  });
});
