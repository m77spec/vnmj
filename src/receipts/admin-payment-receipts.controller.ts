import { Controller, Get, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { PERMISSIONS } from '../auth/permissions/permissions';
import { PaymentReceiptsService } from './payment-receipts.service';

@ApiTags('Admin payment receipts')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('api/admin/finance/receipts')
export class AdminPaymentReceiptsController {
    constructor(private readonly receipts: PaymentReceiptsService) {}

    @Get()
    @Roles(Role.ADMIN, Role.FINANCE)
    @RequirePermissions(PERMISSIONS.FINANCE_READ)
    @ApiOperation({ summary: 'List issued receipts with recipient and delivery details' })
    list() {
        return this.receipts.adminList();
    }

    @Post(':id/resend-email')
    @HttpCode(HttpStatus.OK)
    @Roles(Role.ADMIN, Role.FINANCE)
    @RequirePermissions(PERMISSIONS.FINANCE_WRITE)
    @ApiOperation({ summary: 'Resend a payment receipt PDF to the student by email' })
    resendEmail(@Param('id') id: string) {
        return this.receipts.resendEmail(id);
    }
}
