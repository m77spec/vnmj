import { Controller, Get, Post, Patch, Delete, Body, Param, Request, Res, UseGuards } from '@nestjs/common';
import { basename } from 'path';
import { Response } from 'express';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { PaymentsService } from './payments.service';
import { CurrenciesService } from './currencies.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { PERMISSIONS } from '../auth/permissions/permissions';
import { Role } from '@prisma/client';
import { CheckoutDto } from './dto/commerce.dto';
import { readPrivateUpload } from '../common/private-uploads';

const ALL_ROLES = ['STUDENT', 'INSTRUCTOR', 'COURSE_MANAGER', 'FINANCE', 'ADMIN'];

@ApiTags('Payments & Commerce (المدفوعات والتجارة)')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller()
export class CommerceController {
  constructor(
    private payments: PaymentsService,
    private currencies: CurrenciesService,
  ) {}

  // ---------- Payments ----------

  @ApiOperation({ summary: 'Create a checkout session for an opening' })
  @Roles('STUDENT', 'FINANCE', 'ADMIN')
  @Post('payments/checkout')
  async checkout(@Request() req: any, @Body() dto: CheckoutDto) {
    return this.payments.checkout(req.user.userId, dto.openingId, { provider: dto.provider, couponCode: dto.couponCode });
  }

  @ApiOperation({ summary: 'My payments (student)' })
  @Roles('STUDENT')
  @Get('payments/my')
  myPayments(@Request() req: any) {
    return this.payments.listMy(req.user.userId);
  }

  @ApiOperation({ summary: 'All payments (admin/finance)' })
@Roles(Role.ADMIN, Role.FINANCE)
    @RequirePermissions(PERMISSIONS.PAYMENTS_READ)
    @Get('payments')
  allPayments() {
    return this.payments.listAll();
  }

  @ApiOperation({ summary: 'View a private receipt belonging to a payment (finance/admin)' })
  @Roles(Role.ADMIN, Role.FINANCE)
  @RequirePermissions(PERMISSIONS.PAYMENTS_READ)
  @Get('payments/:id/receipt')
  async paymentReceipt(@Param('id') id: string, @Res() res: Response) {
    const abs = await this.payments.getReceiptPath(id);
    const content = await readPrivateUpload(abs);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Content-Disposition', `inline; filename="${basename(abs).replace(/["\\\r\n]/g, '')}"`);
    res.type(basename(abs));
    return res.send(content);
  }

  @ApiOperation({ summary: 'Cancel a pending payment (owner student, admin, or finance)' })
  @Roles(Role.ADMIN, Role.FINANCE, Role.STUDENT)
  @Post('payments/:id/cancel')
  cancel(@Param('id') id: string, @Request() req: any) {
    return this.payments.cancel(id, req.user.userId, req.user.role);
  }

  // ---------- Currencies ----------

  @ApiOperation({ summary: 'List supported currencies' })
  @Get('currencies')
  listCurrencies() {
    return this.currencies.list();
  }

  @ApiOperation({ summary: 'Convert an amount between currencies' })
  @Get('currencies/convert')
  convert(@Body('amount') amount: number, @Body('from') from: string, @Body('to') to: string) {
    return this.currencies.convert(amount, from, to);
  }

  @ApiOperation({ summary: 'Create a currency (admin)' })
  @Roles(Role.ADMIN)
  @RequirePermissions(PERMISSIONS.PAYMENTS_SETTINGS)
  @Post('currencies')
  createCurrency(@Body('code') code: string, @Body('symbol') symbol: string, @Body('nameAr') nameAr: string, @Body('nameEn') nameEn: string, @Body('rate') rate: number) {
    return this.currencies.create(code, { symbol, nameAr, nameEn, rate });
  }

  @ApiOperation({ summary: 'Update a currency (admin)' })
  @Roles(Role.ADMIN)
  @RequirePermissions(PERMISSIONS.PAYMENTS_SETTINGS)
  @Patch('currencies/:code')
  updateCurrency(@Param('code') code: string, @Body('symbol') symbol: string, @Body('nameAr') nameAr: string, @Body('nameEn') nameEn: string, @Body('rate') rate: number, @Body('isBase') isBase?: boolean) {
    return this.currencies.upsert(code, { symbol, nameAr, nameEn, rate, isBase });
  }

  @ApiOperation({ summary: 'Delete a currency (admin)' })
  @Roles(Role.ADMIN)
  @RequirePermissions(PERMISSIONS.PAYMENTS_SETTINGS)
  @Delete('currencies/:code')
  deleteCurrency(@Param('code') code: string) {
    return this.currencies.delete(code);
  }

}