import {
    Body, Controller, Get, HttpException, HttpStatus, Param, Post, Req, UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { PERMISSIONS } from '../auth/permissions/permissions';
import { InMemoryRateLimiter } from '../common/in-memory-rate-limiter';
import { AuditService } from '../audit/audit.service';
import {
    AddWhatsAppGroupParticipantsDto, SendWhatsAppMediaDto, SendWhatsAppMessageDto,
} from './whatsapp.dto';
import { WhatsAppService } from './whatsapp.service';

@ApiTags('Admin WhatsApp')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('api/admin/whatsapp')
@Roles(Role.ADMIN)
export class WhatsAppController {
    private readonly sendLimiter = new InMemoryRateLimiter(20, 60_000);
    private readonly groupChangeLimiter = new InMemoryRateLimiter(5, 10 * 60_000);

    constructor(
        private readonly whatsapp: WhatsAppService,
        private readonly audit: AuditService,
    ) { }

    @Get('status')
    @RequirePermissions(PERMISSIONS.WHATSAPP_MANAGE)
    @ApiOperation({ summary: 'Get linked WhatsApp device status' })
    status() {
        return this.whatsapp.status();
    }

    @Post('connect')
    @RequirePermissions(PERMISSIONS.WHATSAPP_MANAGE)
    @ApiOperation({ summary: 'Start or resume WhatsApp device pairing' })
    async connect(@Req() req: any) {
        const result = await this.whatsapp.connect();
        await this.audit.logAction('WhatsApp device connection requested', req.ip, req.user.userId);
        return result;
    }

    @Post('logout')
    @RequirePermissions(PERMISSIONS.WHATSAPP_MANAGE)
    @ApiOperation({ summary: 'Unlink the WhatsApp device' })
    async logout(@Req() req: any) {
        const result = await this.whatsapp.logout();
        await this.audit.logAction('WhatsApp device unlinked', req.ip, req.user.userId);
        return result;
    }

    @Get('chats')
    @RequirePermissions(PERMISSIONS.WHATSAPP_MANAGE)
    @ApiOperation({ summary: 'List recent WhatsApp conversations' })
    chats() {
        return this.whatsapp.chats();
    }

    @Get('chats/:jid/messages')
    @RequirePermissions(PERMISSIONS.WHATSAPP_MANAGE)
    @ApiOperation({ summary: 'Get recent messages in a WhatsApp conversation' })
    messages(@Param('jid') jid: string) {
        return this.whatsapp.messages(jid);
    }

    @Post('messages')
    @RequirePermissions(PERMISSIONS.WHATSAPP_MANAGE)
    @ApiOperation({ summary: 'Send a text message to an existing WhatsApp conversation' })
    async sendMessage(@Body() dto: SendWhatsAppMessageDto, @Req() req: any) {
        const userId = req.user.userId as string;
        const ip = req.ip ?? 'unknown';
        if (!this.sendLimiter.allow(`user:${userId}`) || !this.sendLimiter.allow(`ip:${ip}`)) {
            throw new HttpException('Too many WhatsApp messages. Try again later.', HttpStatus.TOO_MANY_REQUESTS);
        }
        const result = await this.whatsapp.sendMessage(dto.chatJid, dto.text.trim());
        await this.audit.logAction('WhatsApp message sent', ip, userId);
        return result;
    }

    @Post('media')
    @RequirePermissions(PERMISSIONS.WHATSAPP_MANAGE)
    @ApiOperation({ summary: 'Send a supported attachment to an existing WhatsApp conversation' })
    async sendMedia(@Body() dto: SendWhatsAppMediaDto, @Req() req: any) {
        const userId = req.user.userId as string;
        const ip = req.ip ?? 'unknown';
        if (!this.sendLimiter.allow(`user:${userId}`) || !this.sendLimiter.allow(`ip:${ip}`)) {
            throw new HttpException('Too many WhatsApp messages. Try again later.', HttpStatus.TOO_MANY_REQUESTS);
        }
        const result = await this.whatsapp.sendMedia({ ...dto, caption: dto.caption.trim() });
        await this.audit.logAction('WhatsApp media message sent', ip, userId);
        return result;
    }

    @Post('group-participants')
    @RequirePermissions(PERMISSIONS.WHATSAPP_MANAGE)
    @ApiOperation({ summary: 'Add consenting phone numbers to an existing WhatsApp group' })
    async addGroupParticipants(@Body() dto: AddWhatsAppGroupParticipantsDto, @Req() req: any) {
        const userId = req.user.userId as string;
        const ip = req.ip ?? 'unknown';
        if (!this.groupChangeLimiter.allow(`user:${userId}`) || !this.groupChangeLimiter.allow(`ip:${ip}`)) {
            throw new HttpException('Too many WhatsApp group changes. Try again later.', HttpStatus.TOO_MANY_REQUESTS);
        }
        const result = await this.whatsapp.addGroupParticipants({
            groupJid: dto.groupJid,
            phoneNumbers: dto.phoneNumbers,
        });
        await this.audit.logAction(
            `WhatsApp group participant addition requested (${dto.phoneNumbers.length} numbers)`,
            ip,
            userId,
        );
        return result;
    }
}
