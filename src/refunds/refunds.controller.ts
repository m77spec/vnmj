import { Controller, Get, Post, Patch, Param, Body, Query, UseGuards, Request, UseInterceptors, UploadedFile, BadRequestException, Res } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { RefundsService } from './refunds.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { StepUpGuard } from '../auth/guards/step-up.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { PERMISSIONS } from '../auth/permissions/permissions';
import { Role } from '@prisma/client';
import { CompleteRefundRequestDto, CreateRefundRequestDto, ReviewRefundRequestDto } from './dto/refund.dto';
import { basename } from 'path';
import { randomUUID } from 'crypto';
import { Response } from 'express';
import { createUploadStorage, removeUploadedFile, uploadUrl } from '../common/upload-storage';
import { hasValidUploadedSignature } from '../common/file-signatures';
import { readPrivateUpload } from '../common/private-uploads';

@ApiTags('Refunds')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('refunds')
export class RefundsController {
    constructor(private readonly refunds: RefundsService) { }

    @ApiOperation({ summary: 'Paid courses the student can request a refund for (window + status)' })
    @Roles(Role.STUDENT)
    @Get('eligibility')
    eligibility(@Request() req: any) {
        return this.refunds.getMyEligibility(req.user.userId);
    }

    @ApiOperation({ summary: 'My refund requests' })
    @Roles(Role.STUDENT)
    @Get('mine')
    mine(@Request() req: any) {
        return this.refunds.listMine(req.user.userId);
    }

    @ApiOperation({ summary: 'Submit a refund request for a paid course' })
    @Roles(Role.STUDENT)
    @Post()
    create(@Request() req: any, @Body() dto: CreateRefundRequestDto) {
        return this.refunds.create(req.user.userId, dto);
    }

    @ApiOperation({ summary: 'List refund requests (finance/admin); optional ?status=PENDING' })
    @Roles(Role.FINANCE, Role.ADMIN)
    @RequirePermissions(PERMISSIONS.REFUNDS_REVIEW)
    @Get()
    list(@Query('status') status?: string) {
        return this.refunds.listAll(status);
    }

    @ApiOperation({ summary: 'Approve or reject a refund request (finance/admin)' })
    @Roles(Role.FINANCE, Role.ADMIN)
    @RequirePermissions(PERMISSIONS.REFUNDS_REVIEW)
    @UseGuards(StepUpGuard)
    @Patch(':id')
    review(@Param('id') id: string, @Body() dto: ReviewRefundRequestDto, @Request() req: any) {
        return this.refunds.review(id, req.user.userId, req.user.role, dto);
    }

    @ApiOperation({ summary: 'Record completion of the manual refund transfer' })
    @Roles(Role.FINANCE, Role.ADMIN)
    @RequirePermissions(PERMISSIONS.REFUNDS_REVIEW)
    @UseGuards(StepUpGuard)
    @Post(':id/complete')
    @UseInterceptors(FileInterceptor('payoutProof', {
        storage: createUploadStorage({
            destination: () => './uploads/private/refund-payout-proofs',
            filename: (_req, file) => {
                const extension = file.mimetype === 'image/png' ? '.png'
                    : file.mimetype === 'image/webp' ? '.webp'
                        : '.jpg';
                return `refund-proof-${randomUUID()}${extension}`;
            },
        }),
        fileFilter: (_req, file, callback) => {
            if (['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
                callback(null, true);
            } else {
                callback(new BadRequestException('Only JPEG, PNG and WEBP proof images are allowed.'), false);
            }
        },
        limits: {
            fileSize: 5 * 1024 * 1024,
            files: 1,
            fields: 5,
            fieldSize: 10 * 1024,
            parts: 8,
        },
    }))
    async complete(
        @Param('id') id: string,
        @Body() dto: CompleteRefundRequestDto,
        @UploadedFile() file: Express.Multer.File | undefined,
        @Request() req: any,
    ) {
        if (file && !hasValidUploadedSignature(file)) {
            await removeUploadedFile(file);
            throw new BadRequestException('Image content does not match its declared type.');
        }
        try {
            return await this.refunds.complete(
                id,
                req.user.userId,
                req.user.role,
                dto,
                file ? uploadUrl(file) : undefined,
            );
        } catch (error) {
            if (file) await removeUploadedFile(file);
            throw error;
        }
    }

    @ApiOperation({ summary: 'View refund payout proof (finance/admin only)' })
    @Roles(Role.FINANCE, Role.ADMIN)
    @RequirePermissions(PERMISSIONS.REFUNDS_REVIEW)
    @Get(':id/payout-proof')
    async payoutProof(@Param('id') id: string, @Request() req: any, @Res() res: Response) {
        const absolutePath = await this.refunds.getPayoutProofPath(id, req.user.role);
        const content = await readPrivateUpload(absolutePath);
        const extension = basename(absolutePath).split('.').pop()?.toLowerCase();
        const contentType = extension === 'png' ? 'image/png'
            : extension === 'webp' ? 'image/webp'
                : 'image/jpeg';
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('Content-Disposition', 'inline; filename="refund-payout-proof"');
        res.type(contentType);
        return res.send(content);
    }
}
