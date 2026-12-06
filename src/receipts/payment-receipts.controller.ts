import { Controller, Get, Param, Request, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { PaymentReceiptsService } from './payment-receipts.service';

@ApiTags('Payment receipts')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('receipts')
export class PaymentReceiptsController {
    constructor(private readonly receipts: PaymentReceiptsService) {}

    @Get('my')
    @Roles(Role.STUDENT)
    @ApiOperation({ summary: 'List the authenticated student’s issued course payment receipts' })
    myReceipts(@Request() req: any) {
        return this.receipts.myReceipts(req.user.userId);
    }

    @Get(':id/pdf')
    @Roles(Role.STUDENT, Role.FINANCE, Role.ADMIN)
    @ApiOperation({ summary: 'Download an issued course payment receipt PDF' })
    async downloadPdf(@Param('id') id: string, @Request() req: any, @Res() res: Response) {
        const { receipt, pdf } = await this.receipts.getPdf(id, req.user.userId, req.user.role);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Length', pdf.length);
        res.setHeader('Content-Disposition', `attachment; filename="${receipt.receiptNumber}.pdf"`);
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
        return res.send(pdf);
    }
}
