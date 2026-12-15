// server/src/chat/calls/direct-calls.controller.ts
import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RateLimit, RateLimitGuard } from '../../common/rate-limit.guard';
import { DirectCallsService } from './direct-calls.service';
import { CALL_KINDS, type CallKind } from './direct-call.rules';

export class StartCallDto {
  @IsIn(CALL_KINDS as unknown as string[])
  kind: CallKind;
}

@ApiTags('calls')
@Controller()
@UseGuards(JwtAuthGuard)
export class DirectCallsController {
  constructor(private calls: DirectCallsService) {}

  @Post('chat/:chatId/calls')
  @UseGuards(RateLimitGuard)
  @RateLimit({ name: 'direct-call-start', limit: 12, windowMs: 60_000 })
  @ApiOperation({ summary: 'Call the other person of a private chat: { kind: "AUDIO" | "VIDEO" }' })
  start(@Req() req: any, @Param('chatId') chatId: string, @Body() body: StartCallDto) {
    return this.calls.start(req.user.id, chatId, body.kind);
  }

  @Get('calls/current')
  @ApiOperation({ summary: 'The call you are in or being rung for right now (null when none)' })
  async current(@Req() req: any) {
    return { call: await this.calls.current(req.user.id) };
  }

  @Post('calls/:id/accept')
  @ApiOperation({ summary: 'Answer a call; returns the connection to join' })
  accept(@Req() req: any, @Param('id') id: string) {
    return this.calls.accept(req.user.id, id);
  }

  @Post('calls/:id/join')
  @ApiOperation({ summary: 'Get back into a call you are in (after a reload or a dropped connection)' })
  join(@Req() req: any, @Param('id') id: string) {
    return this.calls.rejoin(req.user.id, id);
  }

  @Post('calls/:id/decline')
  @ApiOperation({ summary: 'Decline a call that is ringing for you' })
  decline(@Req() req: any, @Param('id') id: string) {
    return this.calls.act(req.user.id, id, 'decline');
  }

  @Post('calls/:id/end')
  @ApiOperation({ summary: 'Hang up (or cancel a call that is still ringing)' })
  end(@Req() req: any, @Param('id') id: string) {
    return this.calls.act(req.user.id, id, 'end');
  }
}
