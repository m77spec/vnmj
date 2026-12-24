import { Injectable, BadRequestException, NotFoundException, ForbiddenException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { EmailService } from '../email/email.service';
import { AuditService } from '../audit/audit.service';
import { ChatService } from '../chat/chat.service';
import { CouponAlreadyRedeemedException, FinanceService } from '../finance/finance.service';
import { Role, PaymentStatus, EnrollmentStatus } from '@prisma/client';
import { claimSeat, releaseSeat, assertOpeningEligible, CapacityConflictException } from '../common/opening-seats';
import { Prisma } from '@prisma/client';
import Stripe from 'stripe';
import { getFrontendUrl } from '../common/frontend-url';
import { PaymentReceiptsService } from '../receipts/payment-receipts.service';
import { resolvePrivateUpload } from '../common/private-uploads';

@Injectable()
export class PaymentsService {
  private stripe: Stripe | null = null;

  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
    private email: EmailService,
    private audit: AuditService,
    private chatService: ChatService,
    private finance: FinanceService,
    private receipts: PaymentReceiptsService,
  ) {
    const key = process.env.STRIPE_SECRET_KEY;
    if (key) {
      this.stripe = new Stripe(key, { apiVersion: '2026-07-29.dahlia' });
    }
  }

  private appUrl() {
    return getFrontendUrl();
  }

  private async resolveOpening(openingId: string) {
    const opening = await this.prisma.courseOpening.findUnique({
      where: { id: openingId },
      include: { course: true, instructor: { select: { id: true, email: true } } },
    });
    if (!opening) throw new NotFoundException('Opening not found');
    return opening;
  }

  /**
   * Approve the enrollment for a successfully paid opening — creating it when
   * needed — and atomically claim a seat for it. Leaves already-held seats
   * untouched (PENDING/RESERVED/APPROVED already occupy their seat).
   */
  private async approveEnrollmentTx(tx: Prisma.TransactionClient, studentId: string, openingId: string, courseId: string) {
    const existing = await tx.enrollment.findUnique({
      where: { studentId_courseId: { studentId, courseId } },
    });
    // RESERVED / PENDING / APPROVED already hold a seat; REJECTED / REVOKED
    // gave theirs back, so (re)claim before flipping to APPROVED.
    const holdsSeat = existing
      && (existing.status === EnrollmentStatus.PENDING
        || existing.status === EnrollmentStatus.RESERVED
        || existing.status === EnrollmentStatus.APPROVED);
    if (!holdsSeat) {
      await claimSeat(tx, openingId);
    }
    if (existing) {
      return tx.enrollment.update({
        where: { id: existing.id },
        data: { openingId, status: EnrollmentStatus.APPROVED },
      });
    }
    return tx.enrollment.create({
      data: { studentId, courseId, openingId, status: EnrollmentStatus.APPROVED },
    });
  }

  async checkout(studentId: string, openingId: string, opts: { provider?: string; couponCode?: string }) {
    const opening = await this.resolveOpening(openingId);
    // Reject closed / unpublished / expired / full openings BEFORE taking money.
    // The authoritative atomic seat reservation happens on payment settlement.
    assertOpeningEligible(opening, { requirePublished: true, enforceDeadline: true });

    const price = Number(opening.price);

    let amount = price;
    let couponCode: string | undefined = opts.couponCode?.trim().toUpperCase() || undefined;
    let couponId: string | undefined;
    if (couponCode) {
      const result = await this.finance.validateCoupon(couponCode, opening.courseId, price, studentId);
      amount = result.finalAmount ?? price;
      couponId = result.id;
    }

    const provider = (opts.provider || 'MANUAL').toUpperCase();
    const stripe = this.stripe;
    if (provider === 'STRIPE' && !stripe) {
      throw new BadRequestException('Online payments are not configured. Please use the manual payment method.');
    }

    const payment = await this.prisma.payment.create({
      data: {
        studentId,
        openingId,
        amount,
        currency: opening.currency,
        provider,
        couponCode,
        couponId,
        description: `Enrollment in ${opening.course.titleEn}`,
      },
    });
    if (provider === 'STRIPE') {
      if (!stripe) {
        throw new BadRequestException('Online payments are not configured. Please use the manual payment method.');
      }
      const intent = await stripe.paymentIntents.create({
        amount: Math.round(amount * 100),
        currency: opening.currency.toLowerCase(),
        metadata: { paymentId: payment.id, openingId, studentId },
        description: payment.description ?? undefined,
        automatic_payment_methods: { enabled: true },
      });
      await this.prisma.payment.update({ where: { id: payment.id }, data: { providerRef: intent.id } });
      return { id: payment.id, provider, clientSecret: intent.client_secret, redirectUrl: null, amount, currency: opening.currency, couponCode, paymentIntentId: intent.id };
    }

    const gateways = await this.prisma.paymentGateway.findMany({ where: { isActive: true } });
    return { id: payment.id, provider: 'MANUAL', clientSecret: null, redirectUrl: null, amount, currency: opening.currency, couponCode, instructions: gateways[0]?.instructions ?? '' };
  }

  async webhookStripe(payload: Buffer, signature: string) {
    if (!this.stripe) throw new BadRequestException('Stripe is not configured');
    let event: Stripe.Event;
    try {
      const secret = process.env.STRIPE_WEBHOOK_SECRET || '';
      event = this.stripe.webhooks.constructEvent(payload, signature, secret);
    } catch (err) {
        // Log detailed error server-side only; return generic message to client
        console.error('[Stripe Webhook] Signature verification failed:', (err as Error).message);
        throw new BadRequestException('Webhook signature verification failed');
    }

    if (event.type === 'payment_intent.succeeded') {
      const intent = event.data.object as Stripe.PaymentIntent;
      const paymentId = intent.metadata?.paymentId;
      if (paymentId) {
        const payment = await this.prisma.payment.findUnique({ where: { id: paymentId }, include: { student: { select: { id: true, email: true } }, opening: true } });
        if (payment) {
          // Idempotency: a duplicate delivery of the same Stripe event must not
          // re-run the settlement (the DB unique PK is the backstop; this fast
          // path short-circuits the retries Stripe sends for 5xx responses).
          const alreadyProcessed = await this.prisma.webhookEvent.findUnique({ where: { id: event.id } });
          if (alreadyProcessed) {
            return { received: true, idempotent: true };
          }
          // Identity check: the settled PaymentIntent must be the one WE created
          // for this payment (providerRef), with a matching charge amount and
          // currency. A mismatch means we should NOT honour the enrollment.
          if (payment.provider && payment.providerRef && payment.providerRef !== intent.id) {
            console.error(`[Stripe Webhook] PaymentIntent mismatch: payment ${paymentId} has providerRef ${payment.providerRef} but event carries ${intent.id}. Refusing to process.`);
            return { received: true, ignored: 'providerRef_mismatch' };
          }
          const expectedCents = Math.round(Number(payment.amount) * 100);
          if (intent.amount !== expectedCents || intent.currency.toLowerCase() !== payment.currency.toLowerCase()) {
            console.error(`[Stripe Webhook] Amount/currency mismatch: payment ${paymentId} expects ${expectedCents}/${payment.currency} but event carries ${intent.amount}/${intent.currency}. Refusing to process.`);
            return { received: true, ignored: 'amount_currency_mismatch' };
          }

          try {
            // One atomic transaction: idempotency record + seat claim + payment
            // PAID + enrollment APPROVED + coupon usage. If ANY step fails the
            // whole thing rolls back, so a retried event replays cleanly and a
            // payment can never end up "paid" without an enrollment.
            await this.prisma.$transaction(async (tx) => {
              await tx.webhookEvent.create({
                data: { id: event.id, type: event.type, paymentId },
              });
              // Enrollment re-approval may (re)claim a seat; this can throw
              // CapacityConflictException when the opening is full.
              const enrollment = await this.approveEnrollmentTx(tx, payment.studentId, payment.openingId, payment.opening.courseId);
              await tx.payment.update({
                where: { id: paymentId },
                data: { status: PaymentStatus.PAID, paidAt: new Date(), enrollmentId: enrollment.id },
              });
              if (payment.couponId || payment.couponCode) {
                const originalPrice = Number(payment.opening.price);
                await this.finance.redeemCoupon(tx, {
                  couponId: payment.couponId,
                  couponCode: payment.couponCode,
                  studentId: payment.studentId,
                  courseId: payment.opening.courseId,
                  paymentId,
                  amountOff: Math.max(0, originalPrice - Number(payment.amount)),
                });
              }
            });

            // The batch room is created and populated here rather than waiting
            // for the student's first GET /chat/rooms, so an approved student
            // finds their cohort waiting instead of an empty panel. Same
            // best-effort contract as the manual review path: a chat failure
            // must not fail a settled payment.
            try {
              const room = await this.chatService.getOrCreateRoomForOpening(payment.openingId);
              await this.chatService.syncRoomMembers(room.id);
            } catch (chatErr) {
              console.error('[Stripe Webhook] Batch chat sync failed:', (chatErr as Error).message);
            }
            await this.audit.logAction(`Stripe payment ${paymentId} confirmed (intent ${intent.id})`, undefined, payment.studentId).catch(() => {});
            try {
              await this.receipts.issueForPayment(paymentId);
            } catch (receiptError) {
              console.error(`[Stripe Webhook] Could not issue receipt for paid payment ${paymentId}:`, (receiptError as Error).message);
            }
          } catch (err) {
            // The seat claim inside the transaction rolled everything back;
            // the student paid but there is no seat. Auto-refund + notify so we
            // never hold money without an enrollment.
            if (err instanceof CapacityConflictException || err instanceof CouponAlreadyRedeemedException) {
              const couponAlreadyUsed = err instanceof CouponAlreadyRedeemedException;
              console.error(couponAlreadyUsed
                ? `[Stripe Webhook] Auto-refunding ${paymentId}: a coupon was already redeemed for student ${payment.studentId} and course ${payment.opening.courseId}.`
                : `[Stripe Webhook] Auto-refunding ${paymentId}: opening ${payment.openingId} is at capacity.`);
              if (!payment.providerRef) {
                throw new ConflictException('Stripe payment intent reference is missing for auto-refund');
              }
              try {
                await this.stripe.refunds.create({ payment_intent: payment.providerRef });
              } catch (refundErr) {
                console.error('[Stripe Webhook] Auto-refund failed:', (refundErr as Error).message);
                // Do not record the webhook or mark the payment refunded unless
                // Stripe confirmed the refund. Stripe will retry this delivery.
                throw refundErr;
              }
              await this.prisma.$transaction(async (tx) => {
                await tx.webhookEvent.create({ data: { id: event.id, type: event.type, paymentId } });
                await tx.payment.update({
                  where: { id: paymentId },
                  data: { status: PaymentStatus.REFUNDED, refundedAt: new Date() },
                });
              });
              await this.audit.logAction(`Stripe payment ${paymentId} auto-refunded (intent ${intent.id})`, undefined, payment.studentId).catch(() => {});
              await this.notifications.notify({
                userId: payment.studentId,
                type: 'payment.refunded',
                titleAr: couponAlreadyUsed ? 'تم استرداد الدفعة المكررة' : 'تم استرداد المبلغ تلقائياً',
                titleEn: couponAlreadyUsed ? 'Duplicate discounted payment refunded' : 'Payment automatically refunded',
                bodyAr: couponAlreadyUsed
                  ? 'سبق استخدام كوبون في تسجيلك بهذه الدورة، لذلك تم استرداد الدفعة المكررة تلقائياً.'
                  : 'وصلت دفعتك بعد امتلاء مقاعد هذه الدورة، لذا تم استرداد المبلغ تلقائياً.',
                bodyEn: couponAlreadyUsed
                  ? 'A coupon was already redeemed for your enrollment in this course, so this duplicate payment was automatically refunded.'
                  : 'Your payment arrived after this course filled up, so it was automatically refunded.',
                data: { paymentId, openingId: payment.openingId },
                email: { to: payment.student.email },
              }).catch(() => {});
              return {
                received: true,
                action: couponAlreadyUsed ? 'auto_refunded_duplicate_coupon' : 'auto_refunded_capacity',
              };
            }
            throw err;
          }
          await this.notifications.notify({
            userId: payment.studentId,
            type: 'payment.confirmed',
            titleAr: 'تم تأكيد الدفع',
            titleEn: 'Payment confirmed',
            bodyAr: 'تم تأكيد دفعتك بنجاح وتم تفعيل تسجيلك في الدورة.',
            bodyEn: 'Your payment was confirmed and your enrollment is now active.',
            data: { paymentId, openingId: payment.openingId },
            email: {
              to: payment.student.email,
            },
          }).catch(() => {});
        } else {
          // Payment record unknown to us (deleted / test data): record the event
          // as processed so Stripe doesn't keep retrying it.
          await this.prisma.webhookEvent.create({ data: { id: event.id, type: event.type, paymentId } }).catch(() => {});
        }
      }
    }
    return { received: true };
  }

  async listMy(studentId: string) {
    return this.prisma.payment.findMany({
      where: { studentId },
      include: { opening: { select: { id: true, nameAr: true, nameEn: true, status: true, course: { select: { id: true, titleAr: true, titleEn: true } } } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async listAll() {
    const payments = await this.prisma.payment.findMany({
      select: {
        id: true,
        amount: true,
        currency: true,
        status: true,
        provider: true,
        method: true,
        createdAt: true,
        paidAt: true,
        reviewedAt: true,
        enrollmentId: true,
        receiptFileUrl: true,
        student: { select: { id: true, email: true, metadata: true } },
        opening: { select: { id: true, nameAr: true, nameEn: true, price: true, course: { select: { id: true, titleAr: true, titleEn: true } } } },
        couponCode: true,
        coupon: { select: { id: true, name: true, sourceName: true, channel: true, type: true, value: true } },
        redemption: { select: { amountOff: true } },
        enrollment: {
          select: {
            id: true,
            status: true,
            reviewedAt: true,
            reviewedBy: { select: { id: true, email: true, role: true } },
            course: { select: { id: true, titleAr: true, titleEn: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return payments.map(({ student, receiptFileUrl, ...payment }) => {
      const metadata = student.metadata;
      const name = metadata && typeof metadata === 'object' && !Array.isArray(metadata)
        ? [metadata.fullName, metadata.nameAr, metadata.nameEn]
          .find((value): value is string => typeof value === 'string' && value.trim().length > 0)
        : undefined;
      const fullName = name?.trim().slice(0, 120) ?? '';
      return {
        ...payment,
        hasReceipt: Boolean(receiptFileUrl),
        student: { id: student.id, email: student.email, fullName },
      };
    });
  }

  async getReceiptPath(paymentId: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      select: { receiptFileUrl: true },
    });
    if (!payment) throw new NotFoundException('Payment not found');
    if (!payment.receiptFileUrl) throw new NotFoundException('No receipt on file');
    return resolvePrivateUpload(payment.receiptFileUrl, ['receipts']);
  }

  async cancel(paymentId: string, actorId: string, role: Role) {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment) throw new NotFoundException('Payment not found');

    const allowed = role === Role.ADMIN || role === Role.FINANCE || payment.studentId === actorId;
    if (!allowed) throw new ForbiddenException('You can only cancel your own pending payments');

    // Only a pending manual payment can be cancelled before review/approval;
    // cancelling an already-decided payment would produce an invalid transition.
    if (payment.status !== PaymentStatus.PENDING) {
      throw new ConflictException(`Only pending payments can be cancelled (current status: ${payment.status})`);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const p = await tx.payment.update({
        where: { id: paymentId },
        data: { status: PaymentStatus.CANCELLED },
      });
      // Cancellation abandons the application, returns its held seat, and
      // permits a later re-application under the same student/course record.
      if (payment.enrollmentId) {
        const enrollment = await tx.enrollment.findUnique({ where: { id: payment.enrollmentId } });
        if (enrollment && (enrollment.status === EnrollmentStatus.PENDING || enrollment.status === EnrollmentStatus.RESERVED)) {
          await tx.enrollment.update({
            where: { id: payment.enrollmentId },
            data: { status: EnrollmentStatus.REVOKED },
          });
          if (enrollment.openingId) {
            await releaseSeat(tx, enrollment.openingId);
          }
        }
      }
      return p;
    });

    await this.audit.logAction(`Payment ${paymentId} cancelled`, undefined, actorId);
    return { ok: true, status: updated.status };
  }
}
