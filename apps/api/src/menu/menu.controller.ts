import { Body, Controller, Get, Header, HttpCode, Param, ParseEnumPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Meal } from '@repo/types';
import { AdminGuard } from '../auth/guards/admin.guard';
import { AnswerMenuDto, AskMenuDto, MEALS, ReportMenuDto, ReviewReportDto, UpdateMenuUserDto } from './dto/menu.dto';
import { MenuReportsService } from './menu-reports.service';
import { Caller } from './menu-viewer';
import type { MenuCaller } from './menu-viewer';
import { MenuService } from './menu.service';

const MEAL_ENUM = Object.fromEntries(MEALS.map((meal) => [meal, meal]));

/** 저메추: 모르는 사람에게 메뉴를 묻고 답한다. 로그인 없이 쓰고, X-Menu-Key 헤더로 같은 브라우저를 알아본다 */
@ApiTags('저메추')
@Controller('menu')
export class MenuController {
  constructor(private readonly menu: MenuService, private readonly reports: MenuReportsService) {}

  @Get('me')
  @ApiOperation({ summary: '내가 묻고 답한 것' })
  getMine(@Caller() caller: MenuCaller) {
    return this.menu.getMine(caller);
  }

  @Get('ranking')
  @Header('Cache-Control', 'public, max-age=300')
  @ApiOperation({ summary: '끼니별로 많이 고른 메뉴 (공개)' })
  getRanking(@Query('meal', new ParseEnumPipe(MEAL_ENUM)) meal: string) {
    return this.menu.getRanking(meal as Meal);
  }

  @Post('questions')
  @ApiOperation({ summary: '메뉴 추천 묻기' })
  ask(@Caller() caller: MenuCaller, @Body() dto: AskMenuDto) {
    return this.menu.ask(caller, dto.meal);
  }

  @Get('next')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: '골라줄 질문 하나 받기 (없으면 question이 null)' })
  async next(@Caller() caller: MenuCaller, @Query('skip') skip?: string) {
    return { question: await this.menu.next(caller, (skip ?? '').split(',').filter(Boolean).slice(-50)) };
  }

  @Post('questions/:id/answer')
  @ApiOperation({ summary: '메뉴 골라주기' })
  answer(@Caller() caller: MenuCaller, @Param('id') id: string, @Body() dto: AnswerMenuDto) {
    return this.menu.answer(caller, id, dto);
  }

  @Post('questions/:id/open')
  @HttpCode(200)
  @ApiOperation({ summary: '받은 답 열어보기' })
  open(@Caller() caller: MenuCaller, @Param('id') id: string) {
    return this.menu.open(caller, id);
  }

  @Post('answers/:id/pick')
  @HttpCode(204)
  @ApiOperation({ summary: '이걸로 먹기' })
  pick(@Caller() caller: MenuCaller, @Param('id') id: string) {
    return this.menu.pick(caller, id);
  }

  @Post('answers/:id/report')
  @HttpCode(204)
  @ApiOperation({ summary: '받은 답 신고' })
  report(@Caller() caller: MenuCaller, @Param('id') id: string, @Body() dto: ReportMenuDto) {
    return this.reports.report(caller, id, dto.reason);
  }
}

@ApiTags('관리자 - 저메추')
@Controller('admin/menu')
@UseGuards(AdminGuard)
export class AdminMenuController {
  constructor(private readonly reports: MenuReportsService) {}

  @Get('reports')
  @ApiOperation({ summary: '신고 목록' })
  findAll() {
    return this.reports.findAll();
  }

  @Patch('reports/:id')
  @HttpCode(204)
  @ApiOperation({ summary: '신고 확인' })
  review(@Param('id') id: string, @Body() dto: ReviewReportDto) {
    return this.reports.review(id, dto.status);
  }

  @Patch('users/:id')
  @HttpCode(204)
  @ApiOperation({ summary: '참여자 제한 바꾸기' })
  updateUser(@Param('id') id: string, @Body() dto: UpdateMenuUserDto) {
    return this.reports.updateUser(id, dto);
  }
}
