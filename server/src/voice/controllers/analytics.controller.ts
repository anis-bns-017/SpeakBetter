
import { Controller, Get, Param, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { AnalyticsService } from '../services/analytics.service';
import { VoiceService } from '../voice.service';

@Controller('voice/analytics')
@UseGuards(JwtAuthGuard)
export class AnalyticsController {
  constructor(
    private analyticsService: AnalyticsService,
    private voiceService: VoiceService,
  ) {}

  // A private room's numbers (and who spoke in it) are only for the people who may see the room

  @Get(':roomId')
  async getRoomAnalytics(@Param('roomId') roomId: string, @Req() req: any) {
    await this.voiceService.assertRoomAccessById(roomId, req.user.id);
    return this.analyticsService.getRoomAnalytics(roomId);
  }

  @Get(':roomId/speakers')
  async getSpeakerStats(@Param('roomId') roomId: string, @Req() req: any) {
    await this.voiceService.assertRoomAccessById(roomId, req.user.id);
    return this.analyticsService.getSpeakerStats(roomId);
  }

  @Get(':roomId/live')
  async getLiveStats(@Param('roomId') roomId: string, @Req() req: any) {
    await this.voiceService.assertRoomAccessById(roomId, req.user.id);
    return this.analyticsService.getLiveRoomStats(roomId);
  }
}