import { menuKey, rejectComment, rejectMenu, tidy } from './menu-text';

describe('rejectMenu', () => {
  it.each(['김치찌개', '김치 찌개', '회', 'BHC 치킨', '짜장면&탕수육', '1인 샤브샤브', '순대국밥(특)', '부대찌개', '꼬막비빔밥'])('메뉴 이름을 받는다: %s', (menu) => {
    expect(rejectMenu(menu)).toBeNull();
  });
  it.each(['', '12345', 'ㅋㅋㅋ', '시 발', '병.신', 'www.a.com', '01012345678', '아아아아아아', '가'])('메뉴 이름이 아니면 막는다: %s', (menu) => {
    expect(rejectMenu(menu)).not.toBeNull();
  });
});

describe('rejectComment', () => {
  it.each(['비 오잖아요', '아직 안 먹어보지 못했다면!', '매운 게 당기는 날 :)'])('보통 말은 받는다: %s', (text) => {
    expect(rejectComment(text)).toBeNull();
  });
  it.each(['오픈채팅 오세요', 'abc.com', '010-1234-5678', '꺼 져', '@someone'])('연락처와 욕은 막는다: %s', (text) => {
    expect(rejectComment(text)).not.toBeNull();
  });
});

it('띄어쓰기가 달라도 같은 메뉴로 센다', () => {
  expect(menuKey('김치 찌개')).toBe(menuKey(tidy('  김치찌개 ')));
});
