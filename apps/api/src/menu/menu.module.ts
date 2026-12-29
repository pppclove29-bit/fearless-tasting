import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { InquiriesModule } from '../inquiries/inquiries.module';
import { AdminMenuController, MenuController } from './menu.controller';
import { MenuLimitsService } from './menu-limits.service';
import { MenuReportsService } from './menu-reports.service';
import { MenuViewerService } from './menu-viewer';
import { MenuService } from './menu.service';

@Module({
  imports: [AuthModule, InquiriesModule],
  controllers: [MenuController, AdminMenuController],
  providers: [MenuService, MenuReportsService, MenuViewerService, MenuLimitsService],
})
export class MenuModule {}
