import { Module } from '@nestjs/common';
import { AdminPaymentReceiptsController } from './admin-payment-receipts.controller';
import { PaymentReceiptsController } from './payment-receipts.controller';
import { PaymentReceiptsService } from './payment-receipts.service';

@Module({
    controllers: [PaymentReceiptsController, AdminPaymentReceiptsController],
    providers: [PaymentReceiptsService],
    exports: [PaymentReceiptsService],
})
export class PaymentReceiptsModule {}
