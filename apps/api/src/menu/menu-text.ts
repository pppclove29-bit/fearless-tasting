/** 저메추 답에 쓸 수 없는 글을 가려낸다. 서로 모르는 사람에게 가는 글이라 짧은 규칙으로 막고, 나머지는 신고로 거른다 */

const BAD_WORDS = [
  '시발', '씨발', '씨바', '시바새', 'ㅅㅂ', 'ㅆㅂ', '병신', 'ㅂㅅ', '븅신', '지랄', 'ㅈㄹ', '좆', '존나', '개새끼', '새끼야', '미친놈', '미친년',
  '꺼져', '닥쳐', '죽어라', '자살', '느금', '니애미', '니엄마', '엠창', '섹스', '섹파', '야동', '자지', '보지', '창녀', '걸레년', '강간',
  '한남충', '김치녀', '홍어년', '틀딱',
];
/** 욕과 글자가 겹치는 말 */
const ALLOWED = ['보지못', '보지마', '보지않', '보지말', '먹어보지', '가보지', '해보지', '시발점'];
const LINK = /https?|www|[a-z0-9]\.(com|net|kr|io|me|co|gg|ly|org|shop|site)|오픈채팅|오픈톡|카톡|텔레그램|인스타|@/i;

const squeeze = (text: string) => text.toLowerCase().replace(/[^0-9a-z가-힣ㄱ-ㅎㅏ-ㅣ]/g, '');

function hasBadWord(text: string): boolean {
  const plain = ALLOWED.reduce((rest, word) => rest.split(word).join(''), squeeze(text));
  return BAD_WORDS.some((word) => plain.includes(word));
}

const isSpam = (text: string) => LINK.test(text) || /\d{5,}/.test(squeeze(text)) || /(.)\1{4,}/.test(text);

/** 순위를 셀 때 "김치 찌개"와 "김치찌개"를 같은 메뉴로 본다 */
export const menuKey = (menu: string) => squeeze(menu);

export const tidy = (text: string | undefined) => (text ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();

/** 문제가 있으면 보여줄 안내 문구, 없으면 null */
export function rejectMenu(menu: string): string | null {
  if (!/^[0-9a-zA-Z가-힣 ()&·-]+$/.test(menu) || !/[a-zA-Z가-힣]{2,}|[탕죽회떡빵밥국면]/.test(menu)) return '메뉴 이름을 적어주세요.';
  return hasBadWord(menu) || isSpam(menu) ? '이 말은 보낼 수 없어요. 메뉴 이름만 적어주세요.' : null;
}

export function rejectComment(comment: string): string | null {
  if (isSpam(comment)) return '한마디에는 링크나 연락처를 적을 수 없어요.';
  return hasBadWord(comment) ? '이 말은 보낼 수 없어요. 받는 사람을 생각해서 다시 적어주세요.' : null;
}
