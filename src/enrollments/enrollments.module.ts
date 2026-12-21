import { Module } from '@nestjs/common';
import { EnrollmentsService } from './enrollments.service';
import { EnrollmentsController } from './enrollments.controller';
import { NotificationsModule } from '../notifications/notifications.module';
import { ChatModule } from '../chat/chat.module';
import { FinanceModule } from '../finance/finance.module';
import { PaymentReceiptsModule } from '../receipts/payment-receipts.module';
import { WhatsAppModule } from '../whatsapp/whatsapp.module';

@Module({
    imports: [NotificationsModule, ChatModule, FinanceModule, PaymentReceiptsModule, WhatsAppModule],
    controllers: [EnrollmentsController],
    providers: [EnrollmentsService],
})
export class EnrollmentsModule { }
