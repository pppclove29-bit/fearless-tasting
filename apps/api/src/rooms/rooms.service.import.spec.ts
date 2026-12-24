import { RoomsService } from './rooms.service';

function setup(existing: string[] = []) {
  const createMany = jest.fn(({ data }: { data: object[] }) => Promise.resolve({ count: data.length }));
  const prisma = {
    read: { user: { findUnique: jest.fn().mockResolvedValue({ nickname: '형준' }) } },
    write: {
      roomRestaurant: {
        findMany: jest.fn().mockResolvedValue(existing.map((name) => ({ name }))),
        createMany,
      },
    },
  };
  const service = new RoomsService(prisma as never, {} as never, {} as never, {} as never);
  const notify = jest.spyOn(service, 'createNotificationForRoom').mockResolvedValue(undefined);
  return { service, createMany, notify };
}

describe('RoomsService.importWishlist', () => {
  it('이름만 위시리스트로 저장하고 알림은 한 번만 보낸다', async () => {
    const { service, createMany, notify } = setup();
    await expect(service.importWishlist('room1', 'u1', ['가', '나', '다'])).resolves.toEqual({
      created: 3,
      skipped: 0,
    });
    expect(createMany.mock.calls[0][0].data[0]).toMatchObject({
      roomId: 'room1', addedById: 'u1', name: '가', address: '', isWishlist: true,
    });
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('방에 있는 이름과 목록 안의 중복은 띄어쓰기·대소문자를 무시하고 건너뛴다', async () => {
    const { service, createMany } = setup(['을지 냉면']);
    await expect(
      service.importWishlist('room1', 'u1', ['을지냉면', 'Bar A', 'bar a', ' 새집 ']),
    ).resolves.toEqual({ created: 2, skipped: 2 });
    expect(createMany.mock.calls[0][0].data).toMatchObject([{ name: 'Bar A' }, { name: '새집' }]);
  });

  it('새로 저장할 것이 없으면 쓰지도 알리지도 않는다', async () => {
    const { service, createMany, notify } = setup(['가']);
    await expect(service.importWishlist('room1', 'u1', ['가'])).resolves.toEqual({ created: 0, skipped: 1 });
    expect(createMany).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });
});
