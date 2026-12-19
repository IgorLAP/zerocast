import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type {
  CreatePipelineRunResponse,
  PipelineRunListView,
  PipelineRunView,
  PipelineStatusView,
} from '@zerocast/contracts';
import type { Response } from 'express';
import { CurrentUser, OptionalUser } from '../auth/current-user.decorator.js';
import { OptionalSessionGuard, SessionGuard } from '../auth/session.guard.js';
import type { SessionUser } from '../auth/sessions.service.js';
import { CreateRunDto } from './dto/create-run.dto.js';
import { PipelineService, runNotFound } from './pipeline.service.js';

@Controller('pipeline')
export class PipelineController {
  constructor(private readonly pipeline: PipelineService) {}

  /** Público; com sessão válida, inclui o limite e os clipes convertidos hoje da conta. */
  @Get('status')
  @UseGuards(OptionalSessionGuard)
  status(@OptionalUser() user: SessionUser | undefined): Promise<PipelineStatusView> {
    return this.pipeline.status(user?.id);
  }

  @Post('runs')
  @HttpCode(202)
  @UseGuards(SessionGuard)
  async create(
    @CurrentUser() user: SessionUser,
    @Body() body: CreateRunDto,
  ): Promise<CreatePipelineRunResponse> {
    return { runId: await this.pipeline.create(user, body.clipSlug) };
  }

  /** Histórico da conta: runs criados nas últimas 24 h, do mais novo para o mais antigo. */
  @Get('runs')
  @UseGuards(SessionGuard)
  list(@CurrentUser() user: SessionUser): Promise<PipelineRunListView> {
    return this.pipeline.list(user.id);
  }

  /** `null` vai como JSON (`null`), não como corpo vazio. */
  @Get('runs/current')
  @UseGuards(SessionGuard)
  async current(@CurrentUser() user: SessionUser, @Res() res: Response): Promise<void> {
    const view: PipelineRunView | null = await this.pipeline.current(user.id);
    res.json(view);
  }

  @Get('runs/:id')
  @UseGuards(SessionGuard)
  get(
    @CurrentUser() user: SessionUser,
    @Param('id', new ParseUUIDPipe({ exceptionFactory: runNotFound })) id: string,
  ): Promise<PipelineRunView> {
    return this.pipeline.get(user.id, id);
  }
}
