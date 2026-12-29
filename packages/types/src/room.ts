export type RoomRole = 'owner' | 'manager' | 'member';

export interface Room {
  id: string;
  name: string;
  inviteCode: string;
  inviteCodeExpiresAt?: string | null;
  ownerId: string;
  isPublic: boolean;
  maxMembers: number;
  announcement?: string | null;
  tabWishlistEnabled: boolean;
  tabRegionEnabled: boolean;
  tabPollEnabled: boolean;
  tabStatsEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RoomMember {
  id: string;
  role: RoomRole;
  roomId: string;
  userId: string;
  joinedAt: string;
}

export interface RoomMemberWithUser extends RoomMember {
  user: { id: string; nickname: string; profileImageUrl: string | null };
}

export type WaitTime = '없음' | '~10분' | '~30분' | '~1시간' | '1시간+';

export interface RoomRestaurant {
  id: string;
  name: string;
  address: string;
  province: string;
  city: string;
  neighborhood: string;
  category: string;
  images?: string[];
  latitude?: number | null;
  longitude?: number | null;
  isClosed: boolean;
  isWishlist: boolean;
  roomId: string;
  addedById: string | null;
  createdAt: string;
  avgRating: number | null;
  _count: { visits: number; reviews: number };
}

// ─── 방문 기록 ───

export interface RoomVisit {
  id: string;
  visitedAt: string;
  memo?: string | null;
  waitTime?: WaitTime | null;
  isDelivery: boolean;
  restaurantId: string;
  createdById: string | null;
  createdAt: string;
}

export interface RoomVisitParticipant {
  id: string;
  visitId: string;
  userId: string;
  user: { id: string; nickname: string; profileImageUrl: string | null };
}

export interface RoomVisitWithDetails extends RoomVisit {
  createdBy: { id: string; nickname: string } | null;
  participants: RoomVisitParticipant[];
  reviews: RoomReviewWithUser[];
  _count: { reviews: number };
}

// ─── 리뷰 ───

export interface RoomReview {
  id: string;
  rating: number;
  content: string;
  wouldRevisit: number;
  tasteRating?: number | null;
  valueRating?: number | null;
  serviceRating?: number | null;
  cleanlinessRating?: number | null;
  accessibilityRating?: number | null;
  favoriteMenu?: string | null;
  tryNextMenu?: string | null;
  images?: string | null;
  visitId: string;
  userId: string;
  createdAt: string;
  updatedAt: string;
}

export interface RoomReviewWithUser extends RoomReview {
  user: { id: string; nickname: string; profileImageUrl: string | null };
}

// ─── 식당 상세 ───

export interface RoomRestaurantDetail extends RoomRestaurant {
  visits: RoomVisitWithDetails[];
  addedBy: { id: string; nickname: string } | null;
}

export interface RoomDetail extends Room {
  members: RoomMemberWithUser[];
  restaurants: RoomRestaurant[];
}

// ─── 공유 링크용 타입 (멤버 정보 제외) ───

export interface SharedRoomTopReview {
  rating: number;
  content: string;
  createdAt: string;
}

export interface SharedRoomRestaurant {
  id: string;
  name: string;
  address: string;
  province: string;
  city: string;
  neighborhood: string;
  category: string;
  images?: string[];
  latitude?: number | null;
  longitude?: number | null;
  reviewCount: number;
  avgRating: number | null;
  // 구조화 데이터(Review 마크업)용 대표 리뷰 (본문 있는 평점순 상위 2개)
  topReviews: SharedRoomTopReview[];
}

export interface SharedRoomVisit {
  id: string;
  visitedAt: string;
  memo?: string | null;
  reviews: SharedRoomReview[];
}

export interface SharedRoomReview {
  id: string;
  rating: number;
  content: string;
  wouldRevisit: number;
  tasteRating?: number | null;
  valueRating?: number | null;
  serviceRating?: number | null;
  cleanlinessRating?: number | null;
  accessibilityRating?: number | null;
  favoriteMenu?: string | null;
  tryNextMenu?: string | null;
  createdAt: string;
}

export interface SharedRoomRestaurantDetail extends SharedRoomRestaurant {
  visits: SharedRoomVisit[];
}

export interface SharedRoomSummary {
  restaurantCount: number;
  totalReviews: number;
  avgRating: number | null;
  topCategories: string[];
  topRegions: string[];
  // 인기 메뉴 (리뷰 favoriteMenu 빈도 상위 3) — AEO 요약/노출용
  topMenus: string[];
  // AEO(답변 엔진 최적화) 자연어 요약 문단 — AI 검색 발췌·인용용
  summaryText: string;
}

export interface SharedRoomDetail {
  id: string;
  name: string;
  restaurants: SharedRoomRestaurant[];
  summary: SharedRoomSummary;
}

// ─── 카테고리/지역 허브 (topic cluster) ───

export interface PublicFacetRestaurant {
  roomId: string;
  id: string;
  name: string;
  address: string;
  category: string;
  city: string;
  neighborhood: string;
  reviewCount: number;
  avgRating: number | null;
  image: string | null;
}

export interface PublicFacet {
  type: 'category' | 'region';
  value: string;
  count: number;
}

// ─── API 응답 타입 ───

export interface RoomListItem extends Room {
  myRole: string;
  memberCount: number;
  restaurantCount: number;
  /** 혼자인 새 방이 식당 한도를 채워, 새 식당 추가에 초대가 필요한 상태 */
  inviteRequired: boolean;
  /** 혼자서 더 추가할 수 있는 식당 수 (null = 제한 없음: 2명 이상이거나 정책 이전 방) */
  soloRestaurantsLeft: number | null;
}

export interface RoomMemberInfo {
  id: string;
  role: string;
  userId: string;
  joinedAt: string;
  user: { id: string; nickname: string; profileImageUrl: string | null };
}

export interface RoomRestaurantInfo extends RoomRestaurant {
  addedBy: { id: string; nickname: string } | null;
  avgRating: number | null;
  hasMyReview?: boolean;
  /** 멤버마다 가장 최근 방문에서 준 점수. 내 점수를 남기기 전에는 rating이 null (방 상세에서만 내려온다) */
  scores?: { userId: string; rating: number | null }[];
  /** 점수를 남길 가장 최근 방문 (방 상세에서만 내려온다) */
  latestVisitId?: string | null;
}

export interface RoomDetailResponse extends Room {
  members: RoomMemberInfo[];
  restaurants: RoomRestaurantInfo[];
  /** 혼자인 새 방이 식당 한도를 채워, 새 식당 추가에 초대가 필요한 상태 */
  inviteRequired: boolean;
  /** 혼자서 더 추가할 수 있는 식당 수 (null = 제한 없음: 2명 이상이거나 정책 이전 방) */
  soloRestaurantsLeft: number | null;
}

export interface RoomRestaurantDetailResponse {
  id: string;
  name: string;
  address: string;
  province: string;
  city: string;
  neighborhood: string;
  category: string;
  images?: string[];
  latitude?: number | null;
  longitude?: number | null;
  isWishlist: boolean;
  isClosed: boolean;
  roomId: string;
  addedById: string | null;
  createdAt: string;
  addedBy: { id: string; nickname: string } | null;
  /** 내 점수를 남기기 전이라 남의 리뷰를 뺀 상태 (몇 개인지는 방문의 _count.reviews) */
  scoresHidden: boolean;
  visits: RoomVisitWithDetails[];
}

export interface PaginatedRestaurants {
  data: RoomRestaurantInfo[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ReviewData {
  rating: number;
  content: string;
  wouldRevisit?: number;
  tasteRating?: number | null;
  valueRating?: number | null;
  serviceRating?: number | null;
  cleanlinessRating?: number | null;
  accessibilityRating?: number | null;
  favoriteMenu?: string | null;
  tryNextMenu?: string | null;
  images?: string | null;
}

export interface ReviewComparison {
  user: { id: string; nickname: string };
  reviewCount: number;
  avgRating: number | null;
  latestReview: {
    rating: number;
    content: string;
    visitedAt: string;
    tasteRating: number | null;
    valueRating: number | null;
    serviceRating: number | null;
    cleanlinessRating: number | null;
    accessibilityRating: number | null;
    wouldRevisit: number;
  } | null;
}

export interface CompareReviewsResponse {
  restaurant: { id: string; name: string; roomId: string };
  comparisons: ReviewComparison[];
}

// ─── 공개 방 목록 ───

export interface PublicRoomListItem {
  id: string;
  name: string;
  memberCount: number;
  restaurantCount: number;
  reviewCount: number;
  avgRating: number | null;
  topCategories: string[];
  updatedAt: string;
}

export interface PaginatedPublicRooms {
  data: PublicRoomListItem[];
  total: number;
  page: number;
  pageSize: number;
}

// ─── 초대 링크 미리보기 (비로그인) ───

export interface InvitePreviewRestaurant {
  name: string;
  category: string;
  neighborhood: string;
  avgRating: number | null;
}

/** 초대 코드로 조회하는 방 미리보기. 로그인 전 "누가 어떤 방에 초대했는지" 보여주는 용도 */
export interface InvitePreview {
  roomName: string;
  owner: { nickname: string; profileImageUrl: string | null };
  memberCount: number;
  maxMembers: number;
  isFull: boolean;
  restaurantCount: number;
  reviewCount: number;
  /** 점수를 물어본 링크로 들어왔을 때 그 식당 이름 */
  askedRestaurant: string | null;
  /** 최근 추가된 식당 최대 3곳 */
  recentRestaurants: InvitePreviewRestaurant[];
}

/** 한 방문의 멤버별 점수. 내 점수를 남기기 전에는 scores가 비어 있다 */
export interface VisitScores {
  restaurant: { id: string; name: string; category: string };
  visitedAt: string;
  room: { name: string; inviteCode: string; memberCount: number };
  myRating: number | null;
  scoredCount: number;
  scores: { nickname: string; rating: number; isMe: boolean }[];
}
