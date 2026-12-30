import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { QrAuditLogsService } from './qr_audit_logs.service';
import { FindQrAuditLogsDto } from './dto';

@Controller()
export class QrAuditLogsMessagesController {
  constructor(private readonly qrAuditLogsService: QrAuditLogsService) {}

  @MessagePattern('sales.qrAudit.findAll')
  findAll(@Payload() filters: FindQrAuditLogsDto) {
    return this.qrAuditLogsService.findAll(filters ?? {});
  }
}
