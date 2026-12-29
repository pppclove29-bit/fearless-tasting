import { IsBoolean, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { Meal, MenuLimit, MenuReportReason } from '@repo/types';

export const MEALS: Meal[] = ['breakfast', 'lunch', 'dinner', 'snack', 'night'];
const REASONS: MenuReportReason[] = ['abuse', 'sexual', 'ad', 'nonsense'];

export class AskMenuDto {
  @ApiProperty({ description: '끼니', enum: MEALS })
  @IsIn(MEALS)
  meal!: Meal;
}

export class AnswerMenuDto {
  @ApiProperty({ description: '추천할 메뉴 (12자)' })
  @IsString()
  @MaxLength(12)
  menu!: string;

  @ApiPropertyOptional({ description: '한마디 (30자, 받는 사람만 본다)' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  comment?: string;
}

export class ReportMenuDto {
  @ApiProperty({ description: '신고 이유', enum: REASONS })
  @IsIn(REASONS)
  reason!: MenuReportReason;
}

export class ReviewReportDto {
  @ApiProperty({ description: 'kept = 문제 있음, dismissed = 문제 없음', enum: ['kept', 'dismissed'] })
  @IsIn(['kept', 'dismissed'])
  status!: 'kept' | 'dismissed';
}

export class UpdateMenuUserDto {
  @ApiPropertyOptional({ description: '제한. auto면 신고 수에 따라 자동으로 정한다', enum: ['none', 'answer', 'all', 'auto'] })
  @IsOptional()
  @IsIn(['none', 'answer', 'all', 'auto'])
  limit?: MenuLimit | 'auto';

  @ApiPropertyOptional({ description: '이 사람의 신고를 제한 계산에서 뺄지' })
  @IsOptional()
  @IsBoolean()
  reportMuted?: boolean;
}
