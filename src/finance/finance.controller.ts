import { Controller, Post, Body } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { FinanceService } from './finance.service';
import { ValidateCouponDto } from './dto/coupon.dto';

@ApiTags('Finance Management')
@Controller('finance')
export class FinanceController {
    constructor(private readonly financeService: FinanceService) {}

    // Shared course links must be previewable before the visitor signs in.
    @ApiOperation({ summary: 'Validate a coupon code and preview the discount' })
    @Throttle({ default: { limit: 30, ttl: 60_000 } })
    @Post('coupons/validate')
    validateCoupon(@Body() dto: ValidateCouponDto) {
        return this.financeService.validateCoupon(dto.code, dto.courseId, dto.price);
    }
}
