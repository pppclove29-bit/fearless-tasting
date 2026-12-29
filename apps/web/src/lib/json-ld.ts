/**
 * JSON-LD 를 <script> 안에 안전하게 넣기 위한 직렬화.
 * JSON.stringify 는 '<' 를 그대로 두므로, 방 이름·리뷰에 '</script>' 가 있으면 스크립트가 닫히고
 * 뒤가 HTML 로 실행된다(저장형 XSS). 유니코드 이스케이프는 JSON 으로 읽으면 원래 글자로 돌아온다.
 * JSON-LD 는 반드시 이 함수로 만든다.
 */
export function jsonLd(data: unknown): string {
  return JSON.stringify(data).replace(
    /[<>&\u2028\u2029]/g,
    (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'),
  );
}

interface GuideArticle {
  siteUrl: string;
  path: string;
  headline: string;
  description: string;
  published: string;
  modified: string;
}

/** 가이드 글 공통 Article. 날짜는 화면에 보이는 수정일(GuideDate.astro)과 같은 값이어야 한다 */
export function guideArticle(g: GuideArticle) {
  const url = g.siteUrl + g.path;
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    '@id': `${url}#article`,
    headline: g.headline,
    description: g.description,
    url,
    mainEntityOfPage: url,
    inLanguage: 'ko',
    image: `${g.siteUrl}/og-image.png?v=2`,
    datePublished: g.published,
    dateModified: g.modified,
    author: { '@id': `${g.siteUrl}/#organization` },
    publisher: { '@id': `${g.siteUrl}/#organization` },
    isPartOf: { '@id': `${g.siteUrl}/#website` },
  };
}
