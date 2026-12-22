import {
    Body, Controller, Delete, Get, HttpException, HttpStatus, Param, Patch, Post, Query, Req, UseGuards,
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
    AddWhatsAppGroupParticipantsDto, AddWhatsAppRecipientDto, SendWhatsAppCampaignDto, SendWhatsAppDirectMessageDto,
    SendWhatsAppMediaDto, SendWhatsAppMessageDto, UpdateWhatsAppRecipientDto, WhatsAppAudienceQueryDto,
} from './whatsapp.dto';
import { WhatsAppService } from './whatsapp.service';

@ApiTags('Admin WhatsApp')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('api/admin/whatsapp')
@Roles(Role.ADMIN)
export class WhatsAppController {
    private readonly sendLimiter = new InMemoryRateLimiter(20, 60_000);
    private readonly directMessageLimiter = new InMemoryRateLimiter(3, 10 * 60_000);
    private readonly groupChangeLimiter = new InMemoryRateLimiter(5, 10 * 60_000);
    private readonly campaignLimiter = new InMemoryRateLimiter(2, 60_000);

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

    @Get('courses')
    @RequirePermissions(PERMISSIONS.WHATSAPP_MANAGE)
    @ApiOperation({ summary: 'List courses available for WhatsApp audience targeting' })
    courses() {
        return this.whatsapp.listCourses();
    }

    @Get('audience')
    @RequirePermissions(PERMISSIONS.WHATSAPP_MANAGE)
    @ApiOperation({ summary: 'List opted-in course audience records with valid phone numbers' })
    audience(@Query() query: WhatsAppAudienceQueryDto) {
        return this.whatsapp.audienceRecipients(query.segment, query.courseId);
    }

    @Get('recipients')
    @RequirePermissions(PERMISSIONS.WHATSAPP_MANAGE)
    @ApiOperation({ summary: 'List configured WhatsApp receipt-alert recipients' })
    recipients() {
        return this.whatsapp.listNotificationRecipients();
    }

    @Post('recipients')
    @RequirePermissions(PERMISSIONS.WHATSAPP_MANAGE)
    @ApiOperation({ summary: 'Add a consenting WhatsApp receipt-alert recipient' })
    async addRecipient(@Body() dto: AddWhatsAppRecipientDto, @Req() req: any) {
        const recipient = await this.whatsapp.addNotificationRecipient(dto);
        await this.audit.logAction('WhatsApp receipt-alert recipient added or updated', req.ip, req.user.userId);
        return recipient;
    }

    @Patch('recipients/:id')
    @RequirePermissions(PERMISSIONS.WHATSAPP_MANAGE)
    @ApiOperation({ summary: 'Update a WhatsApp receipt-alert recipient' })
    async updateRecipient(@Param('id') id: string, @Body() dto: UpdateWhatsAppRecipientDto, @Req() req: any) {
        const recipient = await this.whatsapp.updateNotificationRecipient(id, dto);
        await this.audit.logAction('WhatsApp receipt-alert recipient updated', req.ip, req.user.userId);
        return recipient;
    }

    @Delete('recipients/:id')
    @RequirePermissions(PERMISSIONS.WHATSAPP_MANAGE)
    @ApiOperation({ summary: 'Remove a WhatsApp receipt-alert recipient' })
    async removeRecipient(@Param('id') id: string, @Req() req: any) {
        const result = await this.whatsapp.removeNotificationRecipient(id);
        await this.audit.logAction('WhatsApp receipt-alert recipient removed', req.ip, req.user.userId);
        return result;
    }

    @Post('deliveries/:id/retry')
    @RequirePermissions(PERMISSIONS.WHATSAPP_MANAGE)
    @ApiOperation({ summary: 'Retry a failed WhatsApp campaign or receipt alert' })
    async retryDelivery(@Param('id') id: string, @Req() req: any) {
        const result = await this.whatsapp.retryDelivery(id);
        await this.audit.logAction('WhatsApp delivery retry requested', req.ip, req.user.userId);
        return result;
    }

    @Post('campaigns')
    @RequirePermissions(PERMISSIONS.WHATSAPP_MANAGE)
    @ApiOperation({ summary: 'Queue an opted-in course WhatsApp campaign' })
    async createCampaign(@Body() dto: SendWhatsAppCampaignDto, @Req() req: any) {
        const userId = req.user.userId as string;
        const ip = req.ip ?? 'unknown';
        if (!this.campaignLimiter.allow(`user:${userId}`) || !this.campaignLimiter.allow(`ip:${ip}`)) {
            throw new HttpException('Too many WhatsApp campaigns. Try again later.', HttpStatus.TOO_MANY_REQUESTS);
        }
        const result = await this.whatsapp.enqueueCampaign({
            segment: dto.segment,
            courseId: dto.courseId,
            recipientIds: dto.recipientIds,
            manualRecipients: dto.manualRecipients,
            delaySeconds: dto.delaySeconds,
            text: dto.text,
        });
        await this.audit.logAction(
            `WhatsApp course campaign queued (${result.queued} recipients, segment ${dto.segment})`,
            ip,
            userId,
        );
        return result;
    }

    @Get('deliveries')
    @RequirePermissions(PERMISSIONS.WHATSAPP_MANAGE)
    @ApiOperation({ summary: 'List recent WhatsApp campaign and receipt notification delivery states' })
    deliveries() {
        return this.whatsapp.listDeliveries();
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

    @Post('direct-messages')
    @RequirePermissions(PERMISSIONS.WHATSAPP_MANAGE)
    @ApiOperation({ summary: 'Start a one-to-one WhatsApp conversation with an opted-in recipient' })
    async sendDirectMessage(@Body() dto: SendWhatsAppDirectMessageDto, @Req() req: any) {
        const userId = req.user.userId as string;
        const ip = req.ip ?? 'unknown';
        if (
            !this.sendLimiter.allow(`user:${userId}`)
            || !this.sendLimiter.allow(`ip:${ip}`)
            || !this.directMessageLimiter.allow(`recipient:${dto.phoneNumber}`)
        ) {
            throw new HttpException('Too many WhatsApp messages. Try again later.', HttpStatus.TOO_MANY_REQUESTS);
        }
        const result = await this.whatsapp.sendDirectMessage({
            ...dto,
            text: dto.text.trim(),
            displayName: dto.displayName?.trim(),
            consentConfirmed: true,
        });
        await this.audit.logAction('WhatsApp one-to-one conversation started', ip, userId);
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
