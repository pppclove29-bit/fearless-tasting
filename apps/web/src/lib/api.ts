import type {
  Room, RoomRestaurant, RoomReview, RoomVisitWithDetails,
  SharedRoomDetail, SharedRoomRestaurantDetail,
  AuthUser, RoomListItem, RoomMemberInfo, RoomRestaurantInfo,
  RoomDetailResponse, RoomRestaurantDetailResponse, PaginatedRestaurants,
  ReviewData, ReviewComparison, CompareReviewsResponse,
  Inquiry, Notice, PollOption, Poll, SharedPoll, TimelineItem,
  AppNotification, RoomStats, PlatformStats,
  RankingUser, RankingsResponse, DiscoverRestaurant, DiscoverResponse,
  PublicRoomListItem, PaginatedPublicRooms, InvitePreview, VisitScores,
  Board, BoardListItem, PostAuthor, PostListItem, PaginatedPosts, PostDetail, PostRestaurant,
} from '@repo/types';

export type {
  AuthUser, RoomListItem, RoomMemberInfo, RoomRestaurantInfo,
  RoomDetailResponse, RoomRestaurantDetailResponse, PaginatedRestaurants,
  ReviewData, ReviewComparison, CompareReviewsResponse,
  Inquiry, Notice, PollOption, Poll, SharedPoll, TimelineItem,
  RoomStats, PlatformStats, RankingUser, RankingsResponse,
  DiscoverRestaurant, DiscoverResponse,
  PublicRoomListItem, PaginatedPublicRooms, InvitePreview,
  Board, BoardListItem, PostAuthor, PostListItem, PaginatedPosts, PostDetail, PostRestaurant,
};
export type { AppNotification as Notification } from '@repo/types';

// 활성화 퍼널 계측 — 방 생성→초대→첫 기록→반복 사용을 GA4에서 추적한다.
// API 호출 지점에 붙여야 페이지가 늘어나도 이벤트가 새지 않는다.
import { trackEvent } from './analytics';

import { showToast } from './toast';
export { showToast, showConfirm, showDangerConfirm, showPermissionExplainer, showPermissionDeniedGuide } from './toast';

const API_BASE = import.meta.env.PUBLIC_API_URL || 'http://localhost:4000';

/** 응답 실패 시 서버 에러 메시지를 추출하여 throw */
async function throwIfNotOk(res: Response, fallback: string): Promise<void> {
  if (res.ok) return;
  const body = await res.json().catch(() => null);
  throw new Error(body?.message || fallback);
}

// ─── 토큰 관리 ───

const logoutState = { active: false };

/** JWT payload에서 exp(만료 시각, 초 단위)를 추출 */
function getTokenExp(token: string): number | null {
  try {
    const payload = JSON.parse(atob(token.split('.')[1]));
    return typeof payload.exp === 'number' ? payload.exp : null;
  } catch { return null; }
}

/** access token이 1분 이내 만료인지 확인 */
function isTokenExpiringSoon(): boolean {
  const token = localStorage.getItem('access_token');
  if (!token) return false;
  const exp = getTokenExp(token);
  if (!exp) return false;
  return exp - Date.now() / 1000 < 60;
}

function getAccessToken(): string | null {
  return localStorage.getItem('access_token');
}

function getRefreshToken(): string | null {
  return localStorage.getItem('refresh_token');
}

export function saveTokens(accessToken: string, refreshToken: string) {
  if (logoutState.active) return;
  localStorage.setItem('access_token', accessToken);
  localStorage.setItem('refresh_token', refreshToken);
}

export function clearTokens() {
  localStorage.removeItem('access_token');
  localStorage.removeItem('refresh_token');

  // 가능한 모든 path/domain 조합으로 쿠키 삭제 시도
  const names = ['access_token', 'refresh_token'];
  const domain = location.hostname;
  for (const name of names) {
    document.cookie = `${name}=; Max-Age=0; path=/`;
    document.cookie = `${name}=; Max-Age=0`;
    document.cookie = `${name}=; Max-Age=0; path=/; domain=${domain}`;
    document.cookie = `${name}=; Max-Age=0; path=/; domain=.${domain}`;
    document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
    document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; domain=${domain}`;
    document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; domain=.${domain}`;
  }
}

/**
 * 세션 만료 시 로그인으로 보낸다.
 * 네이티브 앱에서는 웹뷰를 API로 직접 이동시키면 안 된다 — 웹 분기(state=web)로 진행돼
 * 토큰이 웹 origin에 저장되고 앱은 로그인되지 않는다. 앱은 딥링크 경로를 타야 한다.
 */
function redirectToLogin(): void {
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (cap?.isNativePlatform?.()) {
    location.href = '/login';
    return;
  }
  location.href = `${API_BASE}/auth/kakao`;
}

/** Authorization 헤더 포함 fetch 래퍼 (토큰 만료 임박 시 선제 갱신, 만료 시 자동 갱신) */
export async function apiFetch(url: string, init?: RequestInit): Promise<Response> {
  // 만료 1분 전이면 선제적으로 토큰 갱신
  if (isTokenExpiringSoon() && getRefreshToken()) {
    await refreshTokens();
  }

  const token = getAccessToken();
  const headers: Record<string, string> = {
    ...(init?.headers as Record<string, string> ?? {}),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(url, { ...init, headers, credentials: 'omit' });
  } catch {
    showToast('서버에 연결할 수 없습니다. 네트워크를 확인해주세요.');
    throw new Error('네트워크 오류');
  }

  if (res.status === 401) {
    const isPublicUrl = url.includes('/rooms/public') || url.includes('/auth/kakao') || url.includes('/auth/refresh') || url.includes('/boards') || url.startsWith(`${API_BASE}/menu/`);

    if (getRefreshToken()) {
      const refreshed = await refreshTokens();
      if (refreshed) {
        headers['Authorization'] = `Bearer ${getAccessToken()!}`;
        res = await fetch(url, { ...init, headers, credentials: 'omit' });
      } else {
        clearTokens();
        if (!isPublicUrl) redirectToLogin();
        return res;
      }
    } else if (!isPublicUrl) {
      clearTokens();
      redirectToLogin();
      return res;
    }
  }

  if (res.status >= 500) {
    showToast('서버 오류가 발생했습니다. 잠시 후 다시 시도해주세요.');
  }

  return res;
}

/** 토큰 갱신 (내부용, 동시 호출 시 하나만 실행) */
let refreshPromise: Promise<boolean> | null = null;

async function refreshTokens(): Promise<boolean> {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'omit',
        body: JSON.stringify({ refreshToken: getRefreshToken() }),
      });
      if (!res.ok) {
        clearTokens();
        return false;
      }
      const data = await res.json();
      saveTokens(data.accessToken, data.refreshToken);
      return true;
    } catch {
      clearTokens();
      return false;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

/** 닉네임 수정 */
/** 닉네임·프로필 사진 변경. profileImageUrl: 업로드 키로 변경, null이면 사진 삭제, 생략하면 유지 */
export async function updateNickname(nickname: string, profileImageUrl?: string | null): Promise<AuthUser> {
  const body: Record<string, string | null> = { nickname };
  if (profileImageUrl !== undefined) body.profileImageUrl = profileImageUrl;
  const res = await apiFetch(`${API_BASE}/users/me`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  await throwIfNotOk(res, '프로필 변경에 실패했습니다.');
  return res.json();
}

/** 푸시 알림 수신 설정 */
export async function updatePushEnabled(enabled: boolean): Promise<{ id: string; pushEnabled: boolean }> {
  const res = await apiFetch(`${API_BASE}/users/me/push-enabled`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
  });
  await throwIfNotOk(res, '설정 변경에 실패했습니다.');
  return res.json();
}

/** 본인에게 테스트 푸시 발송 (FCM 동작 확인용) */
export async function sendTestPush(): Promise<void> {
  const res = await apiFetch(`${API_BASE}/users/me/push-test`, {
    method: 'POST',
  });
  await throwIfNotOk(res, '테스트 푸시 발송에 실패했습니다.');
}

/** 회원 탈퇴 */
export async function deleteAccount(): Promise<void> {
  const res = await apiFetch(`${API_BASE}/users/me`, { method: 'DELETE' });
  await throwIfNotOk(res, '탈퇴에 실패했습니다.');
}

/** 방 수정 (이름, 최대 인원, 탭 설정 등) */
export async function updateRoom(
  id: string,
  data: string | {
    name?: string;
    maxMembers?: number;
    isPublic?: boolean;
    announcement?: string | null;
    tabWishlistEnabled?: boolean;
    tabRegionEnabled?: boolean;
    tabPollEnabled?: boolean;
    tabStatsEnabled?: boolean;
  },
): Promise<void> {
  const body = typeof data === 'string' ? { name: data } : data;
  const res = await apiFetch(`${API_BASE}/rooms/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  await throwIfNotOk(res, '방 수정에 실패했습니다.');
}

/** 현재 로그인 유저 조회 (비로그인 시 null, 같은 페이지 내 중복 호출 캐싱) */
let currentUserCache: Promise<AuthUser | null> | null = null;

const USER_CACHE_KEY = 'cached_user';

/** sessionStorage에 캐싱된 유저 정보 즉시 반환 (네트워크 없이) */
export function getCachedUser(): AuthUser | null {
  try {
    const raw = sessionStorage.getItem(USER_CACHE_KEY);
    if (!raw) return null;
    if (!getAccessToken() && !getRefreshToken()) {
      sessionStorage.removeItem(USER_CACHE_KEY);
      return null;
    }
    return JSON.parse(raw) as AuthUser;
  } catch {
    return null;
  }
}

function cacheUser(user: AuthUser | null) {
  try {
    if (user) {
      sessionStorage.setItem(USER_CACHE_KEY, JSON.stringify(user));
    } else {
      sessionStorage.removeItem(USER_CACHE_KEY);
    }
  } catch { /* sessionStorage 사용 불가 환경 무시 */ }
}

export function fetchCurrentUser(forceRefresh = false): Promise<AuthUser | null> {
  if (!getAccessToken() && !getRefreshToken()) {
    cacheUser(null);
    return Promise.resolve(null);
  }
  if (currentUserCache && !forceRefresh) return currentUserCache;

  currentUserCache = (async () => {
    try {
      const res = await apiFetch(`${API_BASE}/auth/me`);
      if (!res.ok) {
        cacheUser(null);
        return null;
      }
      const user = await res.json() as AuthUser;
      cacheUser(user);
      return user;
    } catch {
      cacheUser(null);
      return null;
    }
  })();

  return currentUserCache;
}

/** View Transitions 페이지 전환 시 유저 캐시 초기화 */
export function resetUserCache() {
  currentUserCache = null;
}

/** 로그아웃 — 즉시 클라이언트 토큰 삭제, 서버 DB 무효화는 fire-and-forget */
export function logout(): void {
  logoutState.active = true;
  currentUserCache = null;
  cacheUser(null);
  const accessToken = getAccessToken();
  const rt = getRefreshToken();

  // FCM 토큰 삭제 (fire-and-forget, clearTokens 전에 호출)
  const fcmToken = localStorage.getItem('fcm_token');
  if (fcmToken && accessToken) {
    fetch(`${API_BASE}/users/me/fcm-token`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${accessToken}` },
      body: JSON.stringify({ token: fcmToken }),
    }).catch(() => {});
    localStorage.removeItem('fcm_token');
  }

  clearTokens();

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (accessToken) {
    headers['Authorization'] = `Bearer ${accessToken}`;
  }

  fetch(`${API_BASE}/auth/logout`, {
    method: 'POST',
    headers,
    credentials: 'include',
    body: JSON.stringify({ refreshToken: rt }),
  }).catch(() => {});
}

/** 문의 등록 */
export async function createInquiry(data: {
  category: string;
  email: string;
  subject: string;
  content: string;
}): Promise<void> {
  const res = await apiFetch(`${API_BASE}/inquiries`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });

  await throwIfNotOk(res, '문의 등록에 실패했습니다.');
}

/** 문의 목록 조회 (관리자 전용) */
export async function fetchInquiries(): Promise<Inquiry[]> {
  const res = await apiFetch(`${API_BASE}/inquiries`);
  if (!res.ok) return [];
  return res.json();
}

// ─── 방 관련 ───

/** 내 방 목록 */
export async function fetchMyRooms(): Promise<RoomListItem[]> {
  const res = await apiFetch(`${API_BASE}/rooms`);
  if (!res.ok) {
    console.error('[fetchMyRooms] 실패:', res.status, res.statusText);
    return [];
  }
  return res.json();
}

export interface RevisitSuggestion {
  restaurantId: string;
  name: string;
  address: string;
  category: string;
  roomId: string;
  roomName: string;
  lastVisit: string;
  daysAgo: number;
  avgRating: number;
  visitCount: number;
}

/** 재방문 추천 식당 — 내 방의 60일 이상 안 간 고평점 식당 */
export async function fetchRevisitSuggestions(): Promise<RevisitSuggestion[]> {
  const res = await apiFetch(`${API_BASE}/rooms/revisit-suggestions`);
  if (!res.ok) return [];
  return res.json();
}

/** 방 상세 */
export async function fetchRoom(id: string): Promise<RoomDetailResponse> {
  const res = await apiFetch(`${API_BASE}/rooms/${id}`);
  await throwIfNotOk(res, '방 조회에 실패했습니다.');
  return res.json();
}

/** 방 생성 */
export async function createRoom(
  name: string,
  options?: {
    isPublic?: boolean;
    maxMembers?: number;
    tabWishlistEnabled?: boolean;
    tabRegionEnabled?: boolean;
    tabPollEnabled?: boolean;
    tabStatsEnabled?: boolean;
  },
): Promise<Room> {
  const body: Record<string, unknown> = { name, ...(options ?? {}) };
  const res = await apiFetch(`${API_BASE}/rooms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  await throwIfNotOk(res, '방 생성에 실패했습니다.');
  const room: Room = await res.json();
  trackEvent('room_created', {
    room_id: room.id,
    max_members: options?.maxMembers ?? null,
    poll_enabled: options?.tabPollEnabled ?? false,
  });
  return room;
}

/** 초대 코드로 입장. 이미 멤버면 alreadyMember=true로 방을 돌려준다 */
export async function joinRoom(inviteCode: string): Promise<Room & { alreadyMember: boolean }> {
  const res = await apiFetch(`${API_BASE}/rooms/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ inviteCode }),
  });
  await throwIfNotOk(res, '입장에 실패했습니다.');
  const room: Room & { alreadyMember: boolean } = await res.json();
  if (!room.alreadyMember) trackEvent('room_joined', { room_id: room.id, method: 'invite_code' });
  return room;
}

/** 초대 링크 미리보기 (비로그인 가능) */
export async function fetchInvitePreview(inviteCode: string, visitId?: string): Promise<InvitePreview> {
  const res = await apiFetch(
    `${API_BASE}/rooms/invite/${encodeURIComponent(inviteCode)}${visitId ? `?visit=${encodeURIComponent(visitId)}` : ''}`,
  );
  await throwIfNotOk(res, '초대 정보를 불러오지 못했습니다.');
  return res.json();
}

/** 공개 방 참여 (초대 코드 없이, 로그인 필수) */
export async function joinPublicRoom(roomId: string): Promise<Room> {
  const res = await apiFetch(`${API_BASE}/rooms/public/${roomId}/join`, {
    method: 'POST',
  });
  await throwIfNotOk(res, '방 참여에 실패했습니다.');
  const room: Room = await res.json();
  trackEvent('room_joined', { room_id: room.id, method: 'public' });
  return room;
}

/** 방 삭제 */
export async function deleteRoom(id: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/rooms/${id}`, { method: 'DELETE' });
  await throwIfNotOk(res, '방 삭제에 실패했습니다.');
}

/** 방 나가기 */
export async function leaveRoom(id: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/rooms/${id}/leave`, { method: 'POST' });
  await throwIfNotOk(res, '방 나가기에 실패했습니다.');
}

/** 멤버 역할 변경 */
export async function updateRoomMemberRole(roomId: string, userId: string, role: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/rooms/${roomId}/members/${userId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role }),
  });
  await throwIfNotOk(res, '역할 변경에 실패했습니다.');
}

/** 멤버 강퇴 */
export async function kickRoomMember(roomId: string, userId: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/rooms/${roomId}/members/${userId}`, { method: 'DELETE' });
  await throwIfNotOk(res, '강퇴에 실패했습니다.');
}

/** 방장 위임 */
export async function transferOwnership(roomId: string, userId: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/rooms/${roomId}/transfer/${userId}`, { method: 'PATCH' });
  await throwIfNotOk(res, '방장 위임에 실패했습니다.');
}

/** 초대 코드 재생성 */
export async function regenerateInviteCode(roomId: string): Promise<{ inviteCode: string; inviteCodeExpiresAt: string }> {
  const res = await apiFetch(`${API_BASE}/rooms/${roomId}/invite-code`, { method: 'PATCH' });
  await throwIfNotOk(res, '초대 코드 재생성에 실패했습니다.');
  return res.json();
}

/** 식당 등록 중복 에러 (같은 방에 이름+주소 동일) */
export class RestaurantDuplicateError extends Error {
  existingId: string;
  isWishlist: boolean;
  constructor(message: string, existingId: string, isWishlist: boolean) {
    super(message);
    this.name = 'RestaurantDuplicateError';
    this.existingId = existingId;
    this.isWishlist = isWishlist;
  }
}

/** 방 내 식당 등록 */
export async function createRoomRestaurant(
  roomId: string,
  data: Omit<RoomRestaurant, 'id' | 'roomId' | 'addedById' | 'createdAt'>,
): Promise<RoomRestaurant> {
  const res = await apiFetch(`${API_BASE}/rooms/${roomId}/restaurants`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (res.status === 409) {
    const body = await res.json().catch(() => null);
    if (body?.existingId) {
      throw new RestaurantDuplicateError(
        body.message || '이미 등록된 식당입니다.',
        body.existingId,
        !!body.isWishlist,
      );
    }
  }
  await throwIfNotOk(res, '식당 등록에 실패했습니다.');
  const restaurant: RoomRestaurant = await res.json();
  trackEvent('restaurant_added', {
    room_id: roomId,
    is_wishlist: !!data.isWishlist,
    has_category: !!data.category,
  });
  return restaurant;
}

/** 위저드 기록용 새 식당 정보 */
export interface RecordRestaurantInput {
  name: string;
  address: string;
  province: string;
  city: string;
  neighborhood: string;
  category: string;
  latitude?: number;
  longitude?: number;
}

/**
 * 식당 등록 위저드: (새 식당) + 방문 + 리뷰를 한 번에 저장한다 (서버 트랜잭션).
 * 중간 실패 시 아무것도 남지 않는다. 같은 식당이 이미 있으면 RestaurantDuplicateError.
 */
export async function createRoomRecord(
  roomId: string,
  input: {
    restaurantId?: string;
    restaurant?: RecordRestaurantInput;
    clearWishlist?: boolean;
    /** 같은 값으로 다시 보내면 서버가 새로 만들지 않고 이미 저장된 기록을 돌려준다 */
    requestId?: string;
    visit: { visitedAt: string; memo?: string; waitTime?: string };
    review: ReviewData;
  },
): Promise<{ restaurantId: string; visitId: string; reviewId: string; isNewRestaurant: boolean }> {
  const res = await apiFetch(`${API_BASE}/rooms/${roomId}/records`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (res.status === 409) {
    const body = await res.json().catch(() => null);
    if (body?.existingId) {
      throw new RestaurantDuplicateError(body.message || '이미 등록된 식당입니다.', body.existingId, !!body.isWishlist);
    }
  }
  await throwIfNotOk(res, '기록 저장에 실패했습니다.');
  const result: { restaurantId: string; visitId: string; reviewId: string; isNewRestaurant: boolean } = await res.json();

  // 3단계 호출 시절과 같은 퍼널 이벤트를 유지한다 (GA 퍼널 연속성)
  const r = input.review;
  if (result.isNewRestaurant) {
    trackEvent('restaurant_added', { room_id: roomId, is_wishlist: false, has_category: !!input.restaurant?.category });
  }
  trackEvent('visit_created', { room_id: roomId, with_participants: false });
  trackEvent('review_created', {
    room_id: roomId,
    rating: r.rating,
    has_content: !!r.content?.trim(),
    has_detail_rating: !!(r.tasteRating || r.valueRating || r.serviceRating || r.cleanlinessRating || r.accessibilityRating),
  });
  return result;
}

/** 방 내 식당 목록 (페이지네이션) */
export async function fetchRoomRestaurants(
  roomId: string,
  params: { page?: number; pageSize?: number; search?: string; category?: string; sort?: string; wishlist?: boolean; unreviewedOnly?: boolean } = {},
): Promise<PaginatedRestaurants> {
  const qs = new URLSearchParams();
  if (params.page) qs.set('page', String(params.page));
  if (params.pageSize) qs.set('pageSize', String(params.pageSize));
  if (params.search) qs.set('search', params.search);
  if (params.category) qs.set('category', params.category);
  if (params.sort) qs.set('sort', params.sort);
  if (params.wishlist === true) qs.set('wishlist', 'true');
  else if (params.wishlist === false) qs.set('wishlist', 'false');
  if (params.unreviewedOnly) qs.set('unreviewedOnly', 'true');
  const res = await apiFetch(`${API_BASE}/rooms/${roomId}/restaurants?${qs}`);
  await throwIfNotOk(res, '식당 목록 조회에 실패했습니다.');
  return res.json();
}

/** 방 내 식당 상세 (리뷰 포함) */
export async function fetchRoomRestaurant(roomId: string, rid: string): Promise<RoomRestaurantDetailResponse> {
  const res = await apiFetch(`${API_BASE}/rooms/${roomId}/restaurants/${rid}`);
  await throwIfNotOk(res, '식당 조회에 실패했습니다.');
  return res.json();
}

/** 방 내 식당 삭제 */
export async function deleteRoomRestaurant(roomId: string, rid: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/rooms/${roomId}/restaurants/${rid}`, { method: 'DELETE' });
  await throwIfNotOk(res, '식당 삭제에 실패했습니다.');
}

/** 방 내 식당 수정 */
export async function updateRoomRestaurant(
  roomId: string,
  rid: string,
  data: { name?: string; category?: string; address?: string; latitude?: number | null; longitude?: number | null; isClosed?: boolean; images?: string[] },
): Promise<void> {
  const res = await apiFetch(`${API_BASE}/rooms/${roomId}/restaurants/${rid}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  await throwIfNotOk(res, '식당 수정에 실패했습니다.');
}

/** 식당 위시리스트 토글 (방별, 가고 싶은 식당) */
export async function toggleRestaurantWishlist(
  roomId: string,
  rid: string,
): Promise<{ isWishlist: boolean }> {
  const res = await apiFetch(`${API_BASE}/rooms/${roomId}/restaurants/${rid}/wishlist`, {
    method: 'POST',
  });
  await throwIfNotOk(res, '위시리스트 변경에 실패했습니다.');
  return res.json();
}

// ─── 방문 기록 ───

/** 방문 기록 생성 */
export async function createRoomVisit(
  roomId: string,
  rid: string,
  data: { visitedAt: string; memo?: string; waitTime?: string; isDelivery?: boolean; participantIds?: string[] },
): Promise<RoomVisitWithDetails> {
  const res = await apiFetch(`${API_BASE}/rooms/${roomId}/restaurants/${rid}/visits`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  await throwIfNotOk(res, '방문 기록 생성에 실패했습니다.');
  const visit: RoomVisitWithDetails = await res.json();
  trackEvent('visit_created', {
    room_id: roomId,
    with_participants: (data.participantIds?.length ?? 0) > 0,
  });
  return visit;
}

/** 방문 기록 삭제 */
export async function deleteRoomVisit(roomId: string, visitId: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/rooms/${roomId}/visits/${visitId}`, { method: 'DELETE' });
  await throwIfNotOk(res, '방문 기록 삭제에 실패했습니다.');
}

/** 방문 기록 수정 */
export async function updateRoomVisit(
  roomId: string,
  visitId: string,
  data: { visitedAt?: string; memo?: string; waitTime?: string; isDelivery?: boolean },
): Promise<void> {
  const res = await apiFetch(`${API_BASE}/rooms/${roomId}/visits/${visitId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  await throwIfNotOk(res, '방문 기록 수정에 실패했습니다.');
}

// ─── 리뷰 ───

/** 한 방문의 멤버별 점수 (내 점수를 남기기 전에는 다른 사람 점수가 비어 있다) */
export async function fetchVisitScores(roomId: string, visitId: string): Promise<VisitScores> {
  const res = await apiFetch(`${API_BASE}/rooms/${encodeURIComponent(roomId)}/visits/${encodeURIComponent(visitId)}/scores`);
  await throwIfNotOk(res, '점수를 불러오지 못했어요.');
  return res.json();
}

/** 방문 기록에 리뷰 작성 */
export async function createRoomReview(
  roomId: string,
  visitId: string,
  data: ReviewData,
): Promise<RoomReview> {
  const res = await apiFetch(`${API_BASE}/rooms/${roomId}/visits/${visitId}/reviews`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  await throwIfNotOk(res, '리뷰 작성에 실패했습니다.');
  const review: RoomReview = await res.json();
  trackEvent('review_created', {
    room_id: roomId,
    rating: data.rating,
    has_content: !!data.content?.trim(),
    has_detail_rating: !!(data.tasteRating || data.valueRating || data.serviceRating
      || data.cleanlinessRating || data.accessibilityRating),
  });
  return review;
}

/** 리뷰 수정 */
export async function updateRoomReview(
  roomId: string,
  revId: string,
  data: Partial<ReviewData>,
): Promise<RoomReview> {
  const res = await apiFetch(`${API_BASE}/rooms/${roomId}/reviews/${revId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  await throwIfNotOk(res, '리뷰 수정에 실패했습니다.');
  return res.json();
}

/** 리뷰 삭제 */
export async function deleteRoomReview(roomId: string, revId: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/rooms/${roomId}/reviews/${revId}`, { method: 'DELETE' });
  await throwIfNotOk(res, '리뷰 삭제에 실패했습니다.');
}

// ─── 통계 ───

export async function fetchRoomStats(roomId: string): Promise<RoomStats> {
  const res = await apiFetch(`${API_BASE}/rooms/${roomId}/stats`);
  if (res.status === 204) throw new Error('통계 데이터가 없습니다.');
  await throwIfNotOk(res, '통계 조회에 실패했습니다.');
  return res.json();
}

// ─── 플랫폼 공개 통계 ───

export async function fetchPlatformStats(): Promise<PlatformStats> {
  const res = await apiFetch(`${API_BASE}/rooms/platform-stats`);
  await throwIfNotOk(res, '통계 조회에 실패했습니다.');
  return res.json();
}

// ─── 공개 맛집 추천 ───

/** 공개 맛집 추천 리스트 (비로그인 가능) */
export async function fetchDiscover(): Promise<DiscoverResponse> {
  const res = await apiFetch(`${API_BASE}/rooms/discover`);
  await throwIfNotOk(res, '맛집 추천 조회에 실패했습니다.');
  return res.json();
}

// ─── 공지사항 ───

/** 활성 공지 목록 (공개) */
export async function fetchNotices(): Promise<Notice[]> {
  const res = await apiFetch(`${API_BASE}/notices`);
  if (!res.ok) return [];
  return res.json();
}

/** 전체 공지 목록 (관리자용, 비활성 포함) */
export async function fetchAllNotices(): Promise<Notice[]> {
  const res = await apiFetch(`${API_BASE}/notices/all`);
  if (!res.ok) return [];
  return res.json();
}

/** 공지 생성 (관리자) */
export async function createNotice(data: { title: string; content: string; enabled?: boolean; sortOrder?: number }): Promise<Notice> {
  const res = await apiFetch(`${API_BASE}/notices`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  await throwIfNotOk(res, '공지 생성에 실패했습니다.');
  return res.json();
}

/** 공지 수정 (관리자) */
export async function updateNotice(id: string, data: { title?: string; content?: string; enabled?: boolean; sortOrder?: number }): Promise<Notice> {
  const res = await apiFetch(`${API_BASE}/notices/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  await throwIfNotOk(res, '공지 수정에 실패했습니다.');
  return res.json();
}

/** 공지 삭제 (관리자) */
export async function deleteNotice(id: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/notices/${id}`, { method: 'DELETE' });
  await throwIfNotOk(res, '공지 삭제에 실패했습니다.');
}

// ─── 투표 ───

/** 투표 생성 */
export async function createPoll(
  roomId: string,
  data: { title: string; options: { label: string; restaurantId?: string }[]; endsAt?: string },
): Promise<Poll> {
  const res = await apiFetch(`${API_BASE}/rooms/${roomId}/polls`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  await throwIfNotOk(res, '투표 생성에 실패했습니다.');
  const poll: Poll = await res.json();
  trackEvent('poll_created', { room_id: roomId, option_count: data.options.length });
  return poll;
}

/** 투표 목록 조회 */
export async function fetchPolls(roomId: string): Promise<Poll[]> {
  const res = await apiFetch(`${API_BASE}/rooms/${roomId}/polls`);
  if (!res.ok) return [];
  return res.json();
}

/** 투표 참여 */
export async function votePoll(roomId: string, pollId: string, optionId: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/rooms/${roomId}/polls/${pollId}/vote`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ optionId }),
  });
  await throwIfNotOk(res, '투표에 실패했습니다.');
  trackEvent('poll_voted', { room_id: roomId });
}

/** 투표 마감 */
export async function closePoll(roomId: string, pollId: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/rooms/${roomId}/polls/${pollId}/close`, { method: 'PATCH' });
  await throwIfNotOk(res, '투표 마감에 실패했습니다.');
}

// ─── 공유 투표 (비로그인) ───

/**
 * 게스트 식별 토큰. 중복 투표 방지용 랜덤값이며 브라우저에만 저장된다.
 * 지워지면 새로 발급될 뿐이라 개인 식별 용도로는 쓰지 않는다.
 */
export function getGuestKey(): string {
  const KEY = 'guest_key';
  let key = localStorage.getItem(KEY);
  if (!key) {
    key = crypto.randomUUID().replace(/-/g, '');
    localStorage.setItem(KEY, key);
  }
  return key;
}

/** 공유 링크로 투표 조회 (로그인 불필요 → apiFetch 대신 순수 fetch) */
export async function fetchSharedPoll(token: string): Promise<SharedPoll> {
  const res = await fetch(`${API_BASE}/polls/shared/${token}`);
  await throwIfNotOk(res, '투표를 찾을 수 없습니다.');
  return res.json();
}

/** 공유 링크로 투표 참여 (로그인 불필요) */
export async function voteSharedPoll(
  token: string,
  optionId: string,
  guestName?: string,
): Promise<SharedPoll> {
  const res = await fetch(`${API_BASE}/polls/shared/${token}/vote`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ optionId, guestKey: getGuestKey(), guestName }),
  });
  await throwIfNotOk(res, '투표에 실패했습니다.');
  return res.json();
}

// ─── 타임라인 ───

/** 방 활동 타임라인 */
export async function fetchTimeline(roomId: string): Promise<TimelineItem[]> {
  const res = await apiFetch(`${API_BASE}/rooms/${roomId}/timeline`);
  if (!res.ok) return [];
  return res.json();
}

// ─── 알림 ───

/** 내 알림 목록 */
export async function fetchMyNotifications(): Promise<AppNotification[]> {
  const res = await apiFetch(`${API_BASE}/users/me/notifications`);
  if (!res.ok) return [];
  return res.json();
}

/** 안 읽은 알림 수 */
export async function fetchUnreadNotificationCount(): Promise<number> {
  const res = await apiFetch(`${API_BASE}/users/me/notifications/unread-count`);
  if (!res.ok) return 0;
  const data = await res.json();
  return typeof data.count === 'number' ? data.count : 0;
}

/** 알림 모두 읽음 처리 */
export async function markNotificationsRead(): Promise<void> {
  await apiFetch(`${API_BASE}/users/me/notifications/read`, { method: 'PATCH' });
}

// ─── 공개 방 ───

/** 공개 방 목록 (비로그인 가능) */
export async function fetchPublicRooms(page = 1, pageSize = 12): Promise<PaginatedPublicRooms> {
  const res = await apiFetch(`${API_BASE}/rooms/public?page=${page}&pageSize=${pageSize}`);
  await throwIfNotOk(res, '공개 방 목록을 불러올 수 없습니다.');
  return res.json();
}

/** 공개 방 설정 토글 (방장만) */
export async function toggleRoomPublic(roomId: string, isPublic: boolean): Promise<{ isPublic: boolean }> {
  const res = await apiFetch(`${API_BASE}/rooms/${roomId}/public`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ isPublic }),
  });
  await throwIfNotOk(res, '공개 설정 변경에 실패했습니다.');
  return res.json();
}

// ─── 가계정 관리 (관리자) ───

export interface DemoAccount {
  id: string;
  userId: string;
  memo: string | null;
  createdAt: string;
  user: { id: string; nickname: string; profileImageUrl: string | null };
}

export async function fetchDemoAccounts(): Promise<DemoAccount[]> {
  const res = await apiFetch(`${API_BASE}/admin/demo-accounts`);
  await throwIfNotOk(res, '가계정 목록을 불러올 수 없습니다.');
  return res.json();
}

export interface AdminDashboard {
  users: { total: number; dau: number; wau: number; mau: number; newThisWeek: number };
  rooms: { total: number; newThisWeek: number };
  restaurants: { total: number; newThisWeek: number; wishlist: number };
  visits: { total: number; newThisWeek: number };
  reviews: { total: number; newThisWeek: number };
  posts: { total: number; newThisWeek: number };
  daily: {
    signups: { date: string; count: number }[];
    activity: { date: string; visits: number; reviews: number }[];
  };
}

export async function fetchAdminDashboard(): Promise<AdminDashboard> {
  const res = await apiFetch(`${API_BASE}/admin/stats/dashboard`);
  await throwIfNotOk(res, '대시보드를 불러올 수 없습니다.');
  return res.json();
}

/** 온보딩 완료 처리 */
export async function completeOnboarding(): Promise<void> {
  const res = await apiFetch(`${API_BASE}/users/me/onboarding-completed`, {
    method: 'PATCH',
  });
  if (!res.ok) throw new Error('온보딩 처리에 실패했습니다.');
  // 캐시 무효화
  resetUserCache();
}

/** 완료한 튜토리얼 키 목록 */
export async function fetchCompletedTutorials(): Promise<string[]> {
  try {
    const res = await apiFetch(`${API_BASE}/users/me/tutorials`);
    if (!res.ok) return [];
    const body = await res.json();
    return Array.isArray(body?.completed) ? body.completed : [];
  } catch {
    return [];
  }
}

/** 튜토리얼 완료 처리 (idempotent) */
export async function completeTutorial(key: string): Promise<void> {
  try {
    await apiFetch(`${API_BASE}/users/me/tutorials/${encodeURIComponent(key)}/complete`, {
      method: 'POST',
    });
  } catch {
    /* ignore — 다음 방문 시 재시도 */
  }
}

export interface NaverPlaceResult {
  source: 'naver';
  name: string;
  address: string;
  roadAddress: string;
  category: string;
  telephone: string;
  mapx: string;
  mapy: string;
}

/** 네이버 장소 검색 (백엔드 프록시). start=1..1000, 페이지당 5개 */
export async function searchNaverPlaces(query: string, start: number = 1): Promise<{ items: NaverPlaceResult[]; hasMore: boolean }> {
  if (!query || query.trim().length < 2) return { items: [], hasMore: false };
  try {
    const res = await apiFetch(`${API_BASE}/places/naver?q=${encodeURIComponent(query)}&start=${start}`);
    if (!res.ok) return { items: [], hasMore: false };
    const debug = res.headers.get('X-Places-Debug');
    if (debug && debug !== 'ok' && import.meta.env.DEV) {
      console.warn('[naver places]', debug);
    }
    const hasMore = res.headers.get('X-Places-Has-More') === '1';
    const items = await res.json() as NaverPlaceResult[];
    return { items, hasMore };
  } catch {
    return { items: [], hasMore: false };
  }
}

export async function createDemoAccount(nickname: string, memo?: string): Promise<unknown> {
  const res = await apiFetch(`${API_BASE}/admin/demo-accounts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nickname, memo }),
  });
  await throwIfNotOk(res, '가계정 생성에 실패했습니다.');
  return res.json();
}

export async function updateDemoAccount(id: string, data: { nickname?: string; memo?: string; profileImageUrl?: string }): Promise<unknown> {
  const res = await apiFetch(`${API_BASE}/admin/demo-accounts/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  await throwIfNotOk(res, '가계정 수정에 실패했습니다.');
  return res.json();
}

export async function deleteDemoAccount(id: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/admin/demo-accounts/${id}`, { method: 'DELETE' });
  await throwIfNotOk(res, '가계정 삭제에 실패했습니다.');
}

export async function loginAsDemoAccount(id: string): Promise<{ accessToken: string; refreshToken: string }> {
  const res = await apiFetch(`${API_BASE}/admin/demo-accounts/${id}/login`, { method: 'POST' });
  await throwIfNotOk(res, '로그인에 실패했습니다.');
  return res.json();
}

// ─── 유저 관리 (관리자) ───

export interface AdminUserInfo {
  id: string;
  email: string;
  nickname: string;
  role: string;
  profileImageUrl: string | null;
  createdAt: string;
}

export async function searchUserByEmail(email: string): Promise<AdminUserInfo> {
  const res = await apiFetch(`${API_BASE}/admin/users/search?email=${encodeURIComponent(email)}`);
  await throwIfNotOk(res, '유저를 찾을 수 없습니다.');
  return res.json();
}

export async function updateUserRole(userId: string, role: string): Promise<AdminUserInfo> {
  const res = await apiFetch(`${API_BASE}/admin/users/${userId}/role`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role }),
  });
  await throwIfNotOk(res, '권한 변경에 실패했습니다.');
  return res.json();
}

// ─── 커뮤니티 (게시판) ───

/** 게시판 목록 조회 */
export async function fetchBoards(search?: string): Promise<BoardListItem[]> {
  const params = search ? `?search=${encodeURIComponent(search)}` : '';
  const res = await apiFetch(`${API_BASE}/boards${params}`);
  if (!res.ok) return [];
  return res.json();
}

/** 게시판 게시글 목록 (페이지네이션) */
export async function fetchPosts(slug: string, page = 1, pageSize = 20, popularOnly = false): Promise<PaginatedPosts> {
  const params = new URLSearchParams({ page: String(page), limit: String(pageSize) });
  if (popularOnly) params.set('popular', 'true');
  const res = await apiFetch(`${API_BASE}/boards/${slug}/posts?${params}`);
  await throwIfNotOk(res, '게시글 목록을 불러올 수 없습니다.');
  return res.json();
}

/** 게시글 상세 조회 */
export async function fetchPost(slug: string, postId: string): Promise<PostDetail> {
  const res = await apiFetch(`${API_BASE}/boards/${slug}/posts/${postId}`);
  await throwIfNotOk(res, '게시글을 불러올 수 없습니다.');
  return res.json();
}

/** 게시글 작성 */
export async function createPost(
  slug: string,
  title: string,
  content: string,
  isAnonymous?: boolean,
  restaurants?: { name: string; address: string; category?: string; latitude?: number; longitude?: number; kakaoPlaceId?: string }[],
): Promise<PostDetail> {
  const body: { title: string; content: string; isAnonymous?: boolean; restaurants?: { name: string; address: string; category?: string; latitude?: number; longitude?: number; kakaoPlaceId?: string }[] } = { title, content };
  if (isAnonymous) body.isAnonymous = true;
  if (restaurants && restaurants.length > 0) body.restaurants = restaurants;
  const res = await apiFetch(`${API_BASE}/boards/${slug}/posts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  await throwIfNotOk(res, '게시글 작성에 실패했습니다.');
  return res.json();
}

/** 커뮤니티 식당을 방에 추가 */
export async function addRestaurantFromCommunity(
  roomId: string,
  data: { name: string; address: string; province: string; city: string; neighborhood: string; category?: string; latitude?: number; longitude?: number; isWishlist?: boolean },
): Promise<RoomRestaurant> {
  const res = await apiFetch(`${API_BASE}/rooms/${roomId}/restaurants/from-community`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  await throwIfNotOk(res, '식당 추가에 실패했습니다.');
  return res.json();
}

/** 내 게시글 목록 (페이지네이션) */
export async function fetchMyPosts(page = 1, pageSize = 20): Promise<PaginatedPosts> {
  const res = await apiFetch(`${API_BASE}/boards/my-posts?page=${page}&limit=${pageSize}`);
  await throwIfNotOk(res, '내 게시글을 불러올 수 없습니다.');
  return res.json();
}

/** 게시글 수정 */
export async function updatePost(slug: string, postId: string, data: { title?: string; content?: string }): Promise<PostDetail> {
  const res = await apiFetch(`${API_BASE}/boards/${slug}/posts/${postId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  await throwIfNotOk(res, '게시글 수정에 실패했습니다.');
  return res.json();
}

/** 게시글 삭제 */
export async function deletePost(slug: string, postId: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/boards/${slug}/posts/${postId}`, { method: 'DELETE' });
  await throwIfNotOk(res, '게시글 삭제에 실패했습니다.');
}

/** 댓글 작성 */
export async function createComment(slug: string, postId: string, content: string, isAnonymous?: boolean): Promise<void> {
  const res = await apiFetch(`${API_BASE}/boards/${slug}/posts/${postId}/comments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content, ...(isAnonymous !== undefined && { isAnonymous }) }),
  });
  await throwIfNotOk(res, '댓글 작성에 실패했습니다.');
}

/** 댓글 삭제 */
export async function deleteComment(slug: string, postId: string, commentId: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/boards/${slug}/posts/${postId}/comments/${commentId}`, { method: 'DELETE' });
  await throwIfNotOk(res, '댓글 삭제에 실패했습니다.');
}

/** 게시글 추천 토글 */
export async function togglePostLike(slug: string, postId: string): Promise<{ liked: boolean; likeCount: number }> {
  const res = await apiFetch(`${API_BASE}/boards/${slug}/posts/${postId}/like`, { method: 'POST' });
  await throwIfNotOk(res, '추천에 실패했습니다.');
  return res.json();
}

/** 댓글 추천 토글 */
export async function toggleCommentLike(slug: string, postId: string, commentId: string): Promise<{ liked: boolean; likeCount: number }> {
  const res = await apiFetch(`${API_BASE}/boards/${slug}/posts/${postId}/comments/${commentId}/like`, { method: 'POST' });
  await throwIfNotOk(res, '추천에 실패했습니다.');
  return res.json();
}

// ─── 게시판 관리 (관리자) ───

/** 전체 게시판 목록 (관리자, 비활성 포함) */
export async function fetchAllBoards(): Promise<Board[]> {
  const res = await apiFetch(`${API_BASE}/admin/boards`);
  if (!res.ok) return [];
  return res.json();
}

/** 게시판 생성 (관리자) */
export async function createBoard(data: { name: string; slug: string; description?: string; sortOrder?: number; enabled?: boolean; popularThreshold?: number }): Promise<Board> {
  const res = await apiFetch(`${API_BASE}/admin/boards`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  await throwIfNotOk(res, '게시판 생성에 실패했습니다.');
  return res.json();
}

/** 게시판 수정 (관리자) */
export async function updateBoard(id: string, data: Partial<{ name: string; slug: string; description: string; sortOrder: number; enabled: boolean; popularThreshold: number }>): Promise<Board> {
  const res = await apiFetch(`${API_BASE}/admin/boards/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  await throwIfNotOk(res, '게시판 수정에 실패했습니다.');
  return res.json();
}

/** 게시판 삭제 (관리자) */
export async function deleteBoard(id: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/admin/boards/${id}`, { method: 'DELETE' });
  await throwIfNotOk(res, '게시판 삭제에 실패했습니다.');
}

// ─── 요구사항 (Feature Requests) ───

export interface FeatureRequestItem {
  id: number;
  title: string;
  state: string;
  createdAt: string;
  url: string;
}

/** 요구사항 등록 (GitHub Issue 생성) */
export async function createFeatureRequest(title: string, description: string): Promise<{ number: number; html_url: string }> {
  const res = await apiFetch(`${API_BASE}/admin/feature-requests`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, description }),
  });
  await throwIfNotOk(res, '요구사항 등록에 실패했습니다.');
  return res.json();
}

/** 요구사항 목록 조회 */
export async function fetchFeatureRequests(): Promise<FeatureRequestItem[]> {
  const res = await apiFetch(`${API_BASE}/admin/feature-requests`);
  await throwIfNotOk(res, '요구사항 목록을 불러올 수 없습니다.');
  return res.json();
}

export async function fetchRequestComments(issueNumber: number): Promise<{ id: number; body: string; author: string; createdAt: string }[]> {
  const res = await apiFetch(`${API_BASE}/admin/feature-requests/${issueNumber}/comments`);
  await throwIfNotOk(res, '댓글을 불러올 수 없습니다.');
  return res.json();
}

export async function addRequestComment(issueNumber: number, comment: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/admin/feature-requests/${issueNumber}/comments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ comment }),
  });
  await throwIfNotOk(res, '댓글 작성에 실패했습니다.');
}

// ─── 카테고리 ───

export interface CategoryPublic {
  id: number;
  name: string;
  emoji: string | null;
}

export interface CategoryAdmin extends CategoryPublic {
  displayOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CategoryMappingItem {
  id: number;
  rawInput: string;
  categoryId: number;
  category: { id: number; name: string; emoji: string | null };
}

export interface UnmappedCategoryItem {
  rawInput: string;
  count: number;
}

/** 활성 카테고리 목록 (공개) */
export async function fetchActiveCategories(): Promise<CategoryPublic[]> {
  const res = await fetch(`${API_BASE}/categories`);
  if (!res.ok) return [];
  return res.json();
}

/** 관리자: 전체 카테고리 */
export async function fetchAllCategories(): Promise<CategoryAdmin[]> {
  const res = await apiFetch(`${API_BASE}/admin/categories`);
  if (!res.ok) return [];
  return res.json();
}

export async function createCategory(data: { name: string; emoji?: string; displayOrder?: number; isActive?: boolean }): Promise<CategoryAdmin> {
  const res = await apiFetch(`${API_BASE}/admin/categories`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  await throwIfNotOk(res, '카테고리 생성에 실패했습니다.');
  return res.json();
}

export async function updateCategory(id: number, data: Partial<{ name: string; emoji: string | null; displayOrder: number; isActive: boolean }>): Promise<CategoryAdmin> {
  const res = await apiFetch(`${API_BASE}/admin/categories/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  await throwIfNotOk(res, '카테고리 수정에 실패했습니다.');
  return res.json();
}

export async function deleteCategory(id: number): Promise<void> {
  const res = await apiFetch(`${API_BASE}/admin/categories/${id}`, { method: 'DELETE' });
  await throwIfNotOk(res, '카테고리 삭제에 실패했습니다.');
}

/** 관리자: 미매핑 원본 값 목록 */
export async function fetchUnmappedCategories(): Promise<UnmappedCategoryItem[]> {
  const res = await apiFetch(`${API_BASE}/admin/categories/unmapped`);
  if (!res.ok) return [];
  return res.json();
}

/** 관리자: 매핑 규칙 목록 */
export async function fetchCategoryMappings(): Promise<CategoryMappingItem[]> {
  const res = await apiFetch(`${API_BASE}/admin/categories/mappings`);
  if (!res.ok) return [];
  return res.json();
}

/** 관리자: 매핑 생성/수정 (+ 기존 식당 일괄 반영) */
export async function upsertCategoryMapping(rawInput: string, categoryId: number): Promise<{ mapping: CategoryMappingItem; updatedRestaurants: number }> {
  const res = await apiFetch(`${API_BASE}/admin/categories/mappings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rawInput, categoryId }),
  });
  await throwIfNotOk(res, '매핑 저장에 실패했습니다.');
  return res.json();
}

export async function deleteCategoryMapping(id: number): Promise<void> {
  const res = await apiFetch(`${API_BASE}/admin/categories/mappings/${id}`, { method: 'DELETE' });
  await throwIfNotOk(res, '매핑 삭제에 실패했습니다.');
}

