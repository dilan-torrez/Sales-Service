import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { QrPaymentsService } from './qr_payments.service';
import {
  BcbPaymentNotificationDto,
  FindPendingQrDto,
  GenerateQrDto,
  GetQrStatusDto,
} from './dto';

@Controller()
export class QrPaymentsMessagesController {
  constructor(private readonly qrPaymentsService: QrPaymentsService) {}

  @MessagePattern('sales.qr.generate')
  generateQr(@Payload() payload: GenerateQrDto) {
    return this.qrPaymentsService.generateQr(payload);
  }

  @MessagePattern('sales.qr.status')
  status(@Payload() payload: GetQrStatusDto) {
    return this.qrPaymentsService.getStatus(payload ?? {});
  }

  @MessagePattern('sales.qr.pending')
  pending(@Payload() payload: FindPendingQrDto) {
    return this.qrPaymentsService.findPending(payload ?? {});
  }

  @MessagePattern('sales.bcbPaymentNotification')
  bcbPaymentNotification(@Payload() payload: BcbPaymentNotificationDto) {
    return this.qrPaymentsService.processBcbPaymentNotification(payload, 'BCB_WEBHOOK');
  }
}
