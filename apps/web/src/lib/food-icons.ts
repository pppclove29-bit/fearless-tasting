/** 식당 분류 그림 (직접 그린 SVG). 사진이 없는 식당의 자리를 채운다 */
const ART = {
  rice:
    '<path d="M7 19c0-7 6-11 13-11s13 4 13 11z" fill="#fff"/><path d="M7 19c0-7 6-11 13-11s13 4 13 11z" fill="#e9e4da" opacity=".55"/><path d="M4 19h32c0 8-5 13-11 14v2H15v-2C9 32 4 27 4 19z" fill="#3f78c9"/><path d="M4 19h32l-.4 3.500H4.400z" fill="#6ba0e6"/><path d="M15 13l2-2M21 12l2 1M18 16h2" stroke="#cfc6b4" stroke-width="1.600" stroke-linecap="round"/>',
  noodle:
    '<path d="M11 6l3 14M16 5l1 14" stroke="#b98a5a" stroke-width="2.2" stroke-linecap="round"/><path d="M8 19c1-5 5-7 12-7s11 2 12 7z" fill="#ffd978"/><path d="M12 19c0-3 3-4 5-2M19 18c1-3 5-3 7 0" stroke="#e8a92e" stroke-width="1.8" fill="none" stroke-linecap="round"/><path d="M4 19h32c0 8-5 13-11 14v2H15v-2C9 32 4 27 4 19z" fill="#d8453c"/><path d="M4 19h32l-.4 3.5H4.4z" fill="#f07a6b"/>',
  cafe:
    '<path d="M27 16h3a5 5 0 0 1 0 10h-3" fill="none" stroke="#c98b5b" stroke-width="3"/><path d="M7 13h21v13a7 7 0 0 1-7 7h-7a7 7 0 0 1-7-7z" fill="#e2a673"/><ellipse cx="17.500" cy="13" rx="10.500" ry="3.400" fill="#6b3d22"/><path d="M14 13c1-1.500 3-1.500 3.500 0 .5-1.500 2.500-1.500 3.500 0-.8 1.400-2.400 1.900-3.500 2.200-1.100-.3-2.700-.8-3.500-2.200z" fill="#f5dcc4"/><path d="M14 8c-1-1.500 1-2.500 0-4M21 8c-1-1.500 1-2.500 0-4" stroke="#b9bfc8" stroke-width="1.800" stroke-linecap="round" fill="none"/>',
  meat:
    '<path d="M6 17C6 9 14 5 22 6s13 7 12 14-6 7-9 11-9 4-13 1S6 23 6 17z" fill="#d8453c"/><path d="M6 17C6 9 14 5 22 6s13 7 12 14-6 7-9 11-9 4-13 1S6 23 6 17z" fill="none" stroke="#ffd9cf" stroke-width="3"/><circle cx="17" cy="17" r="5" fill="#fff3ea"/><circle cx="17" cy="17" r="2.200" fill="#e9b9a0"/><path d="M25 14c2 1 3 3 2.500 5.500M20 26c2-.5 3.500-1.800 4-3.500" stroke="#ff9d8f" stroke-width="2" stroke-linecap="round" fill="none"/>',
  sushi:
    '<rect x="5" y="19" width="30" height="13" rx="6.500" fill="#fff"/><rect x="5" y="19" width="30" height="13" rx="6.500" fill="#e9e4da" opacity=".5"/><path d="M4 20c1-7 8-10 16-10s15 3 16 10c.3 2.500-3 3-5 2-6-3-16-3-22 0-2 1-5.300.5-5-2z" fill="#ff8559"/><path d="M12 12l-3 7M20 10.500l-2 7M28 12l-1 6" stroke="#ffd0bb" stroke-width="2.200" stroke-linecap="round"/>',
  pasta:
    '<ellipse cx="20" cy="25" rx="17" ry="9" fill="#dfe4ea"/><ellipse cx="20" cy="23" rx="13" ry="6.500" fill="#fff"/><path d="M10 22c1-7 6-10 10-10s9 3 10 10c-5 4-15 4-20 0z" fill="#ffcf5c"/><path d="M13 21c2-5 6-6 10-5M17 23c2-4 6-5 10-3" stroke="#e8a92e" stroke-width="1.800" fill="none" stroke-linecap="round"/><circle cx="20" cy="13" r="3.500" fill="#e34b3b"/>',
  burger:
    '<path d="M6 18c0-7 6-11 14-11s14 4 14 11z" fill="#eaa14b"/><path d="M14 12.500l1.500-.8M21 11l1.500.6M26 14l1.200-.9" stroke="#fff0d0" stroke-width="1.700" stroke-linecap="round"/><path d="M5 19h30c.6 3-1.500 4-3.500 3-2-1.200-3.500 1.500-6 .5s-3.500 1.300-6 .3-3.500 1.200-6 .2-3 .9-5 0-4-1-3.500-4z" fill="#7cc576"/><rect x="6" y="23" width="28" height="5" rx="2.500" fill="#8a4b2d"/><path d="M6 29h28c0 4-3 6-6 6H12c-3 0-6-2-6-6z" fill="#eaa14b"/>',
  beer:
    '<path d="M27 16h3a4 4 0 0 1 4 4v5a4 4 0 0 1-4 4h-3" fill="none" stroke="#c9d1da" stroke-width="3"/><path d="M8 13h20v19a3 3 0 0 1-3 3H11a3 3 0 0 1-3-3z" fill="#ffc23d"/><path d="M13.500 19v11M18 19v11M22.500 19v11" stroke="#f0a31c" stroke-width="2.200" stroke-linecap="round"/><path d="M7 14a4.500 4.500 0 0 1 4-7 6.500 6.500 0 0 1 12-.5A4.800 4.800 0 0 1 29 14c-1.500 2.500-4 1.500-5 .8-2 2-4.500 1.600-6 .2-2 1.800-4.500 1.500-6 0-1.500 1-3.800 1-5-1z" fill="#f4f1ea"/>',
  plate:
    '<circle cx="20" cy="20" r="11" fill="#dfe4ea"/><circle cx="20" cy="20" r="7" fill="#fff"/><path d="M4 8v6a2.500 2.500 0 0 0 5 0V8M6.500 8v25" stroke="#8b95a1" stroke-width="2" stroke-linecap="round" fill="none"/><path d="M35 33V8c-3 1.500-4 5-4 10 0 2 1.500 3 4 3" stroke="#8b95a1" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
} as const;

/** 분류 이름은 직접 입력과 지도 검색 결과가 섞여 있어(예: "소고기구이", "카페,디저트") 낱말로 고른다. 위에 있을수록 먼저 */
const RULES: [RegExp, keyof typeof ART][] = [
  [/카페|커피|디저트|베이커리|빵|브런치|간식|^차$|도넛|아이스크림/, 'cafe'],
  [/술집|주점|호프|와인|이자카야|맥주|칵테일|^바$/, 'beer'],
  [/패스트푸드|버거|샌드위치|토스트/, 'burger'],
  [/고기|갈비|삼겹|구이|곱창|막창|스테이크|육류|족발|보쌈|치킨|닭|오리/, 'meat'],
  [/냉면|국수|라멘|라면|우동|소바|중식|중국|짬뽕|짜장|분식|떡볶이|베트남|쌀국수|태국|아시아/, 'noodle'],
  [/일식|초밥|스시|회|해산물|해물|생선|조개|대게|롤|참치|장어/, 'sushi'],
  [/양식|이탈리아|파스타|피자|남미|멕시코|프랑스|스페인/, 'pasta'],
  [/한식|밥|국|찌개|탕|백반|죽|찜|인도|카레/, 'rice'],
];

export function foodIcon(category: string | null | undefined): string {
  const key = RULES.find(([re]) => re.test(category ?? ''))?.[1] ?? 'plate';
  return `<svg viewBox="0 0 40 40" aria-hidden="true">${ART[key]}</svg>`;
}
