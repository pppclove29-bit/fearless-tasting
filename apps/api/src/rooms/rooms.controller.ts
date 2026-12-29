import { Controller, Get, Post, Patch, Delete, Param, Body, Query, UseGuards, Req, NotFoundException } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiParam, ApiQuery } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RoomMemberGuard } from './guards/room-member.guard';
import { RoomUnlockedGuard } from './guards/room-unlocked.guard';
import { RoomsService } from './rooms.service';
import { RoomStatsService } from './room-stats.service';
import { CreateRoomDto } from './dto/create-room.dto';
import { JoinRoomDto } from './dto/join-room.dto';
import { CreateRoomRestaurantDto } from './dto/create-room-restaurant.dto';
import { CreateRoomReviewDto } from './dto/create-room-review.dto';
import { CreateRoomRecordDto } from './dto/create-room-record.dto';
import { UpdateRoomReviewDto } from './dto/update-room-review.dto';
import { CreateRoomVisitDto } from './dto/create-room-visit.dto';
import { UpdateMemberRoleDto } from './dto/update-member-role.dto';
import { TogglePublicDto } from './dto/toggle-public.dto';
import { UpdateRoomDto } from './dto/update-room.dto';
import { UpdateRoomRestaurantDto } from './dto/update-room-restaurant.dto';
import { UpdateRoomVisitDto } from './dto/update-room-visit.dto';
import { CreatePollDto } from './dto/create-poll.dto';
import { CreateRestaurantFromCommunityDto } from './dto/create-restaurant-from-community.dto';


interface RequestWithRoomMember extends Request {
  roomMember: { role: 'owner' | 'manager' | 'member' };
}

@ApiTags('방')
@Controller('rooms')
export class RoomsController {
  constructor(
    private readonly roomsService: RoomsService,
    private readonly roomStatsService: RoomStatsService,
  ) {}

  // ─── 방 관리 ───

  /** 방 생성 */
  @Post()
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: '방 생성' })
  create(@CurrentUser() user: { id: string }, @Body() dto: CreateRoomDto) {
    return this.roomsService.create(dto.name, user.id, {
      isPublic: dto.isPublic,
      maxMembers: dto.maxMembers,
      tabWishlistEnabled: dto.tabWishlistEnabled,
      tabRegionEnabled: dto.tabRegionEnabled,
      tabPollEnabled: dto.tabPollEnabled,
      tabStatsEnabled: dto.tabStatsEnabled,
    });
  }

  /** 내 방 목록 */
  @Get()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: '내 방 목록' })
  findMyRooms(@CurrentUser() user: { id: string }) {
    return this.roomsService.findMyRooms(user.id);
  }

  /** 재방문 추천 — 내 방의 식당 중 60일 이상 안 간 고평점 식당 */
  @Get('revisit-suggestions')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: '재방문 추천 식당' })
  getRevisitSuggestions(@CurrentUser() user: { id: string }) {
    return this.roomsService.getRevisitSuggestions(user.id);
  }

  /** 초대 코드로 입장 */
  @Post('join')
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: '초대 코드로 방 입장' })
  join(@CurrentUser() user: { id: string }, @Body() dto: JoinRoomDto) {
    return this.roomsService.join(dto.inviteCode, user.id);
  }

  // ─── 공개 API (비로그인) ───

  /** 초대 링크 미리보기 — 로그인 전에 방 이름·방장·식당 일부를 보여준다 */
  @Get('invite/:code')
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  @ApiOperation({ summary: '초대 코드로 방 미리보기 (비로그인 가능)' })
  @ApiParam({ name: 'code', description: '8자 초대 코드' })
  @ApiQuery({ name: 'visit', required: false, description: '점수를 물어본 방문 ID (있으면 식당 이름을 함께 내려준다)' })
  getInvitePreview(@Param('code') code: string, @Query('visit') visitId?: string) {
    if (!/^[0-9a-zA-Z]{8}$/.test(code)) throw new NotFoundException('유효하지 않은 초대 코드입니다');
    return this.roomsService.getInvitePreview(code, typeof visitId === 'string' ? visitId.slice(0, 50) : undefined);
  }

  /** 플랫폼 공개 통계 */
  @Get('platform-stats')
  @ApiOperation({ summary: '플랫폼 공개 통계 (비로그인 가능)' })
  getPlatformStats() {
    return this.roomStatsService.getPlatformStats();
  }

  /** 공개 맛집 추천 (로그인 불필요) */
  @Get('discover')
  @ApiOperation({ summary: '공개 맛집 추천 리스트 (비로그인 가능)' })
  getDiscoverRestaurants() {
    return this.roomsService.getDiscoverRestaurants();
  }

  // ─── 공개 방 API (비로그인) ───

  /** 공개 방 목록 */
  @Get('public')
  @ApiOperation({ summary: '공개 방 목록 (비로그인 가능)' })
  findPublicRooms(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.roomsService.findPublicRooms(
      page ? parseInt(page, 10) : 1,
      pageSize ? Math.min(50, parseInt(pageSize, 10)) : 10,
    );
  }

  /** 공개 방 sitemap용 ID 목록 */
  @Get('public/sitemap-ids')
  @ApiOperation({ summary: '공개 방 ID 목록 (sitemap용, 비로그인 가능)' })
  getPublicRoomSitemapIds() {
    return this.roomsService.findPublicRoomIds();
  }

  /** 공개 방 식당 sitemap용 목록 (roomId + restaurantId) */
  @Get('public/sitemap-restaurant-ids')
  @ApiOperation({ summary: '공개 방 식당 목록 (sitemap용, 비로그인 가능)' })
  getPublicRoomRestaurantSitemapIds() {
    return this.roomsService.findPublicRoomRestaurantSitemapEntries();
  }

  /** 허브 facet 목록 (카테고리·지역, sitemap용) */
  @Get('public/facets')
  @ApiOperation({ summary: '공개 허브 facet 목록 (비로그인 가능)' })
  getPublicFacets() {
    return this.roomsService.findPublicFacets();
  }

  /** 카테고리/지역 허브 — 식당 목록 */
  @Get('public/facet')
  @ApiOperation({ summary: '카테고리/지역 허브 식당 목록 (비로그인 가능)' })
  getPublicFacetRestaurants(
    @Query('type') type: string,
    @Query('value') value: string,
  ) {
    const facetType = type === 'region' ? 'region' : 'category';
    return this.roomsService.findPublicRestaurantsByFacet(facetType, value ?? '');
  }

  /** 공개 방 상세 */
  @Get('public/:id')
  @ApiOperation({ summary: '공개 방 상세 (비로그인 가능)' })
  @ApiParam({ name: 'id', description: '방 ID' })
  findPublicRoomDetail(@Param('id') id: string) {
    return this.roomsService.findPublicRoomDetail(id);
  }

  /** 관련 공개 방 추천 (카테고리 겹침 순) */
  @Get('public/:id/related')
  @ApiOperation({ summary: '관련 공개 방 추천 (비로그인 가능)' })
  @ApiParam({ name: 'id', description: '방 ID' })
  findRelatedPublicRooms(@Param('id') id: string) {
    return this.roomsService.findRelatedPublicRooms(id);
  }

  /** 공개 방 참여 (로그인 필수, 초대 코드 불필요) */
  @Post('public/:id/join')
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: '공개 방 참여 (로그인 필수)' })
  @ApiParam({ name: 'id', description: '방 ID' })
  joinPublicRoom(@Param('id') id: string, @CurrentUser() user: { id: string }) {
    return this.roomsService.joinPublicRoom(id, user.id);
  }

  /** 공개 방 식당 상세 */
  @Get('public/:id/restaurants/:rid')
  @ApiOperation({ summary: '공개 방 식당 상세 (비로그인 가능)' })
  @ApiParam({ name: 'id', description: '방 ID' })
  @ApiParam({ name: 'rid', description: '식당 ID' })
  findPublicRoomRestaurantDetail(
    @Param('id') id: string,
    @Param('rid') rid: string,
  ) {
    return this.roomsService.findPublicRoomRestaurantDetail(id, rid);
  }

  /** 방 통계 */
  @Get(':id/stats')
  @UseGuards(RoomMemberGuard)
  @ApiOperation({ summary: '방 통계 조회' })
  @ApiParam({ name: 'id', description: '방 ID' })
  getRoomStats(@Param('id') id: string, @CurrentUser() user: { id: string }) {
    return this.roomStatsService.getRoomStats(id, user.id);
  }

  /** 방 상세 */
  @Get(':id')
  @UseGuards(RoomMemberGuard)
  @ApiOperation({ summary: '방 상세 조회' })
  @ApiParam({ name: 'id', description: '방 ID' })
  findOne(@Param('id') id: string, @CurrentUser() user: { id: string }) {
    return this.roomsService.findOne(id, user.id);
  }

  /** 방 설정 수정 */
  @Patch(':id')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: '방 설정 수정 (방장만)' })
  @ApiParam({ name: 'id', description: '방 ID' })
  updateRoom(
    @Param('id') id: string,
    @CurrentUser() user: { id: string },
    @Body() dto: UpdateRoomDto,
  ) {
    return this.roomsService.updateRoom(id, user.id, {
      name: dto.name,
      maxMembers: dto.maxMembers,
      isPublic: dto.isPublic,
      announcement: dto.announcement,
      tabWishlistEnabled: dto.tabWishlistEnabled,
      tabRegionEnabled: dto.tabRegionEnabled,
      tabPollEnabled: dto.tabPollEnabled,
      tabStatsEnabled: dto.tabStatsEnabled,
    });
  }

  /** 방 삭제 */
  @Delete(':id')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: '방 삭제 (방장만)' })
  @ApiParam({ name: 'id', description: '방 ID' })
  remove(@Param('id') id: string, @CurrentUser() user: { id: string }) {
    return this.roomsService.remove(id, user.id);
  }

  /** 초대 코드 재생성 (owner만) */
  @Patch(':id/invite-code')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: '초대 코드 재생성 (방장만, 24시간 만료)' })
  @ApiParam({ name: 'id', description: '방 ID' })
  regenerateInviteCode(
    @Param('id') id: string,
    @CurrentUser() user: { id: string },
  ) {
    return this.roomsService.regenerateInviteCode(id, user.id);
  }

  /** 공개 방 설정 (owner만) */
  @Patch(':id/public')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: '공개 방 설정 (방장만)' })
  @ApiParam({ name: 'id', description: '방 ID' })
  togglePublic(
    @Param('id') id: string,
    @CurrentUser() user: { id: string },
    @Body() dto: TogglePublicDto,
  ) {
    return this.roomsService.togglePublic(id, user.id, dto.isPublic);
  }

  /** 멤버 역할 변경 */
  @Patch(':id/members/:userId')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: '멤버 역할 변경 (방장만)' })
  @ApiParam({ name: 'id', description: '방 ID' })
  @ApiParam({ name: 'userId', description: '대상 유저 ID' })
  updateMemberRole(
    @Param('id') id: string,
    @Param('userId') targetUserId: string,
    @CurrentUser() user: { id: string },
    @Body() dto: UpdateMemberRoleDto,
  ) {
    return this.roomsService.updateMemberRole(id, targetUserId, dto.role, user.id);
  }

  /** 멤버 강퇴 */
  @Delete(':id/members/:userId')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: '멤버 강퇴 (방장만)' })
  @ApiParam({ name: 'id', description: '방 ID' })
  @ApiParam({ name: 'userId', description: '대상 유저 ID' })
  kickMember(
    @Param('id') id: string,
    @Param('userId') targetUserId: string,
    @CurrentUser() user: { id: string },
  ) {
    return this.roomsService.kickMember(id, targetUserId, user.id);
  }

  /** 방장 위임 */
  @Patch(':id/transfer/:userId')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: '방장 위임 (방장만)' })
  @ApiParam({ name: 'id', description: '방 ID' })
  @ApiParam({ name: 'userId', description: '대상 유저 ID' })
  transferOwnership(
    @Param('id') id: string,
    @Param('userId') targetUserId: string,
    @CurrentUser() user: { id: string },
  ) {
    return this.roomsService.transferOwnership(id, targetUserId, user.id);
  }

  /** 방 나가기 */
  @Post(':id/leave')
  @UseGuards(RoomMemberGuard)
  @ApiOperation({ summary: '방 나가기' })
  @ApiParam({ name: 'id', description: '방 ID' })
  leave(@Param('id') id: string, @CurrentUser() user: { id: string }) {
    return this.roomsService.leave(id, user.id);
  }

  // ─── 방 내 식당 ───

  /** 방 내 식당 목록 (페이지네이션) */
  @Get(':id/restaurants')
  @UseGuards(RoomMemberGuard)
  @ApiOperation({ summary: '방 내 식당 목록 (페이지네이션)' })
  @ApiParam({ name: 'id', description: '방 ID' })
  findRestaurants(
    @Param('id') id: string,
    @CurrentUser() user: { id: string },
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('search') search?: string,
    @Query('category') category?: string,
    @Query('sort') sort?: string,
    @Query('wishlist') wishlist?: string,
    @Query('unreviewedOnly') unreviewedOnly?: string,
  ) {
    return this.roomsService.findRestaurants(id, user.id, {
      page: page ? parseInt(page, 10) : undefined,
      pageSize: pageSize ? parseInt(pageSize, 10) : undefined,
      search,
      category,
      sort,
      wishlist,
      unreviewedOnly,
    });
  }

  /** 방 내 식당 등록 */
  @Post(':id/restaurants')
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @UseGuards(RoomMemberGuard, RoomUnlockedGuard)
  @ApiOperation({ summary: '방 내 식당 등록' })
  @ApiParam({ name: 'id', description: '방 ID' })
  createRestaurant(
    @Param('id') id: string,
    @CurrentUser() user: { id: string },
    @Body() dto: CreateRoomRestaurantDto,
  ) {
    return this.roomsService.createRestaurant(
      id, user.id, dto.name, dto.address, dto.province, dto.city, dto.neighborhood, dto.category, dto.images, dto.latitude, dto.longitude, dto.isWishlist,
    );
  }

  /** 식당 등록 위저드: (식당) + 방문 + 리뷰를 한 번에 저장 (전부 성공 또는 전부 실패) */
  @Post(':id/records')
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @UseGuards(RoomMemberGuard, RoomUnlockedGuard)
  @ApiOperation({ summary: '식당·방문·리뷰 한 번에 기록 (트랜잭션)' })
  @ApiParam({ name: 'id', description: '방 ID' })
  createRecord(
    @Param('id') id: string,
    @CurrentUser() user: { id: string },
    @Body() dto: CreateRoomRecordDto,
  ) {
    const { restaurant: rest, visit, review } = dto;
    return this.roomsService.createRecord(id, user.id, {
      restaurantId: dto.restaurantId,
      restaurant: rest && {
        name: rest.name, address: rest.address, province: rest.province, city: rest.city,
        neighborhood: rest.neighborhood, category: rest.category, images: rest.images,
        latitude: rest.latitude, longitude: rest.longitude,
      },
      clearWishlist: dto.clearWishlist,
      requestId: dto.requestId,
      visit: {
        visitedAt: visit.visitedAt, memo: visit.memo, waitTime: visit.waitTime, isDelivery: visit.isDelivery,
      },
      review: {
        rating: review.rating, content: review.content, wouldRevisit: review.wouldRevisit,
        tasteRating: review.tasteRating, valueRating: review.valueRating, serviceRating: review.serviceRating,
        cleanlinessRating: review.cleanlinessRating, accessibilityRating: review.accessibilityRating,
        favoriteMenu: review.favoriteMenu, tryNextMenu: review.tryNextMenu, images: review.images,
      },
    });
  }

  /** 커뮤니티 게시글에서 식당 추가 */
  @Post(':id/restaurants/from-community')
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @UseGuards(RoomMemberGuard, RoomUnlockedGuard)
  @ApiOperation({ summary: '커뮤니티 게시글에서 방에 식당 추가' })
  @ApiParam({ name: 'id', description: '방 ID' })
  createRestaurantFromCommunity(
    @Param('id') id: string,
    @CurrentUser() user: { id: string },
    @Body() dto: CreateRestaurantFromCommunityDto,
  ) {
    return this.roomsService.createRestaurant(
      id, user.id, dto.name, dto.address, dto.province, dto.city, dto.neighborhood, dto.category || '기타', undefined, dto.latitude, dto.longitude, dto.isWishlist,
    );
  }

  /** 방 내 식당 상세 */
  @Get(':id/restaurants/:rid')
  @UseGuards(RoomMemberGuard)
  @ApiOperation({ summary: '방 내 식당 상세 (리뷰 포함)' })
  @ApiParam({ name: 'id', description: '방 ID' })
  @ApiParam({ name: 'rid', description: '식당 ID' })
  async findRestaurantDetail(
    @Param('id') id: string,
    @Param('rid') rid: string,
    @CurrentUser() user: { id: string },
    @Req() req: RequestWithRoomMember,
  ) {
    const detail = await this.roomsService.findRestaurantDetail(id, rid, user.id);
    return { ...detail, myRole: req.roomMember.role };
  }

  /** 방 내 식당 수정 */
  @Patch(':id/restaurants/:rid')
  @UseGuards(RoomMemberGuard)
  @ApiOperation({ summary: '방 내 식당 수정 (본인 또는 매니저+)' })
  @ApiParam({ name: 'id', description: '방 ID' })
  @ApiParam({ name: 'rid', description: '식당 ID' })
  updateRestaurant(
    @Param('id') id: string,
    @Param('rid') rid: string,
    @CurrentUser() user: { id: string },
    @Req() req: RequestWithRoomMember,
    @Body() dto: UpdateRoomRestaurantDto,
  ) {
    return this.roomsService.updateRestaurant(id, rid, user.id, req.roomMember.role, {
      name: dto.name,
      category: dto.category,
      address: dto.address,
      latitude: dto.latitude,
      longitude: dto.longitude,
      isClosed: dto.isClosed,
      images: dto.images,
    });
  }

  /** 방 내 식당 삭제 */
  @Delete(':id/restaurants/:rid')
  @UseGuards(RoomMemberGuard)
  @ApiOperation({ summary: '방 내 식당 삭제 (본인 또는 매니저+)' })
  @ApiParam({ name: 'id', description: '방 ID' })
  @ApiParam({ name: 'rid', description: '식당 ID' })
  removeRestaurant(
    @Param('id') id: string,
    @Param('rid') rid: string,
    @CurrentUser() user: { id: string },
    @Req() req: RequestWithRoomMember,
  ) {
    return this.roomsService.removeRestaurant(id, rid, user.id, req.roomMember.role);
  }

  /** 식당 위시리스트 토글 (방별, 가고 싶은 식당) */
  @Post(':id/restaurants/:rid/wishlist')
  @UseGuards(RoomMemberGuard)
  @ApiOperation({ summary: '식당 위시리스트 토글 (방별, 가고 싶은 식당)' })
  @ApiParam({ name: 'id', description: '방 ID' })
  @ApiParam({ name: 'rid', description: '식당 ID' })
  toggleWishlist(@Param('id') id: string, @Param('rid') rid: string) {
    return this.roomsService.toggleWishlist(id, rid);
  }

  // ─── 방문 기록 ───

  /** 방문 기록 생성 */
  @Post(':id/restaurants/:rid/visits')
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @UseGuards(RoomMemberGuard)
  @ApiOperation({ summary: '방문 기록 생성' })
  @ApiParam({ name: 'id', description: '방 ID' })
  @ApiParam({ name: 'rid', description: '식당 ID' })
  createVisit(
    @Param('id') id: string,
    @Param('rid') rid: string,
    @CurrentUser() user: { id: string },
    @Body() dto: CreateRoomVisitDto,
  ) {
    return this.roomsService.createVisit(id, rid, user.id, dto.visitedAt, dto.memo, dto.waitTime, dto.isDelivery, dto.participantIds);
  }

  /** 방문 기록 수정 (생성자 or 매니저+) */
  @Patch(':id/visits/:visitId')
  @UseGuards(RoomMemberGuard)
  @ApiOperation({ summary: '방문 기록 수정 (생성자 또는 매니저+)' })
  @ApiParam({ name: 'id', description: '방 ID' })
  @ApiParam({ name: 'visitId', description: '방문 ID' })
  updateVisit(
    @Param('id') id: string,
    @Param('visitId') visitId: string,
    @CurrentUser() user: { id: string },
    @Req() req: RequestWithRoomMember,
    @Body() dto: UpdateRoomVisitDto,
  ) {
    return this.roomsService.updateVisit(id, visitId, user.id, req.roomMember.role, {
      visitedAt: dto.visitedAt,
      memo: dto.memo,
      waitTime: dto.waitTime,
      isDelivery: dto.isDelivery,
    });
  }

  /** 방문 기록 삭제 (생성자 or 매니저+) */
  @Delete(':id/visits/:visitId')
  @UseGuards(RoomMemberGuard)
  @ApiOperation({ summary: '방문 기록 삭제 (생성자 또는 매니저+)' })
  @ApiParam({ name: 'id', description: '방 ID' })
  @ApiParam({ name: 'visitId', description: '방문 ID' })
  removeVisit(
    @Param('id') id: string,
    @Param('visitId') visitId: string,
    @CurrentUser() user: { id: string },
    @Req() req: RequestWithRoomMember,
  ) {
    return this.roomsService.removeVisit(id, visitId, user.id, req.roomMember.role);
  }

  // ─── 방 내 리뷰 ───

  /** 방문의 멤버별 점수 (친구에게 점수 물어보기) */
  @Get(':id/visits/:visitId/scores')
  @UseGuards(RoomMemberGuard)
  @ApiOperation({ summary: '방문의 멤버별 점수. 내 점수를 남기기 전에는 다른 사람 점수를 숨긴다' })
  @ApiParam({ name: 'id', description: '방 ID' })
  @ApiParam({ name: 'visitId', description: '방문 ID' })
  getVisitScores(@Param('id') id: string, @Param('visitId') visitId: string, @CurrentUser() user: { id: string }) {
    return this.roomsService.getVisitScores(id, visitId, user.id);
  }

  /** 방문 기록에 리뷰 작성 */
  @Post(':id/visits/:visitId/reviews')
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @UseGuards(RoomMemberGuard)
  @ApiOperation({ summary: '방문 기록에 리뷰 작성 (방문당 1인 1리뷰)' })
  @ApiParam({ name: 'id', description: '방 ID' })
  @ApiParam({ name: 'visitId', description: '방문 ID' })
  createReview(
    @Param('id') id: string,
    @Param('visitId') visitId: string,
    @CurrentUser() user: { id: string },
    @Body() dto: CreateRoomReviewDto,
  ) {
    return this.roomsService.createReview(
      id, visitId, user.id, dto.rating, dto.content, dto.wouldRevisit,
      dto.tasteRating, dto.valueRating, dto.serviceRating,
      dto.cleanlinessRating, dto.accessibilityRating,
      dto.favoriteMenu, dto.tryNextMenu, dto.images,
    );
  }

  /** 리뷰 수정 (본인만) */
  @Patch(':id/reviews/:revId')
  @UseGuards(RoomMemberGuard)
  @ApiOperation({ summary: '리뷰 수정 (본인만)' })
  @ApiParam({ name: 'id', description: '방 ID' })
  @ApiParam({ name: 'revId', description: '리뷰 ID' })
  updateReview(
    @Param('id') id: string,
    @Param('revId') revId: string,
    @CurrentUser() user: { id: string },
    @Body() dto: UpdateRoomReviewDto,
  ) {
    return this.roomsService.updateReview(id, revId, user.id, {
      rating: dto.rating,
      content: dto.content,
      wouldRevisit: dto.wouldRevisit,
      tasteRating: dto.tasteRating,
      valueRating: dto.valueRating,
      serviceRating: dto.serviceRating,
      cleanlinessRating: dto.cleanlinessRating,
      accessibilityRating: dto.accessibilityRating,
      favoriteMenu: dto.favoriteMenu,
      tryNextMenu: dto.tryNextMenu,
    });
  }

  /** 리뷰 삭제 (본인 또는 매니저+) */
  @Delete(':id/reviews/:revId')
  @UseGuards(RoomMemberGuard)
  @ApiOperation({ summary: '리뷰 삭제 (본인 또는 매니저+)' })
  @ApiParam({ name: 'id', description: '방 ID' })
  @ApiParam({ name: 'revId', description: '리뷰 ID' })
  removeReview(
    @Param('id') id: string,
    @Param('revId') revId: string,
    @CurrentUser() user: { id: string },
    @Req() req: RequestWithRoomMember,
  ) {
    return this.roomsService.removeReview(id, revId, user.id, req.roomMember.role);
  }

  // ─── 투표 ───

  /** 투표 생성 */
  @Post(':id/polls')
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  // 투표는 강제 초대에서 제외한다: 비회원도 링크로 투표할 수 있어 사람을 모으는 수단이고,
  // 회식 템플릿이 방 생성 직후(멤버 1명) 기본 투표를 만든다
  @UseGuards(RoomMemberGuard)
  @ApiOperation({ summary: '투표 생성' })
  @ApiParam({ name: 'id', description: '방 ID' })
  createPoll(
    @Param('id') id: string,
    @CurrentUser() user: { id: string },
    @Body() dto: CreatePollDto,
  ) {
    return this.roomsService.createPoll(id, user.id, dto.title, dto.options, dto.endsAt);
  }

  /** 투표 목록 조회 */
  @Get(':id/polls')
  @UseGuards(RoomMemberGuard)
  @ApiOperation({ summary: '투표 목록 조회' })
  @ApiParam({ name: 'id', description: '방 ID' })
  getPolls(@Param('id') id: string) {
    return this.roomsService.getPolls(id);
  }

  /** 투표 참여 */
  @Post(':id/polls/:pollId/vote')
  @UseGuards(RoomMemberGuard)
  @ApiOperation({ summary: '투표 참여 (선택지에 투표)' })
  @ApiParam({ name: 'id', description: '방 ID' })
  @ApiParam({ name: 'pollId', description: '투표 ID' })
  votePoll(
    @Param('id') id: string,
    @Param('pollId') pollId: string,
    @CurrentUser() user: { id: string },
    @Body() body: { optionId: string },
  ) {
    return this.roomsService.votePoll(id, pollId, body.optionId, user.id);
  }

  /** 투표 마감 */
  @Patch(':id/polls/:pollId/close')
  @UseGuards(RoomMemberGuard)
  @ApiOperation({ summary: '투표 마감 (생성자만)' })
  @ApiParam({ name: 'id', description: '방 ID' })
  @ApiParam({ name: 'pollId', description: '투표 ID' })
  closePoll(
    @Param('id') id: string,
    @Param('pollId') pollId: string,
    @CurrentUser() user: { id: string },
  ) {
    return this.roomsService.closePoll(id, pollId, user.id);
  }

  // ─── 타임라인 ───

  /** 방 활동 타임라인 */
  @Get(':id/timeline')
  @UseGuards(RoomMemberGuard)
  @ApiOperation({ summary: '방 활동 타임라인' })
  @ApiParam({ name: 'id', description: '방 ID' })
  getTimeline(@Param('id') id: string, @CurrentUser() user: { id: string }) {
    return this.roomsService.getTimeline(id, user.id);
  }

  // ─── 리뷰 비교 ───

  /** 식당별 멤버 리뷰 비교 */
  @Get(':id/restaurants/:rid/compare')
  @UseGuards(RoomMemberGuard)
  @ApiOperation({ summary: '식당별 멤버 리뷰 비교' })
  @ApiParam({ name: 'id', description: '방 ID' })
  @ApiParam({ name: 'rid', description: '식당 ID' })
  compareReviews(@Param('id') id: string, @Param('rid') rid: string, @CurrentUser() user: { id: string }) {
    return this.roomsService.compareReviews(id, rid, user.id);
  }

}
