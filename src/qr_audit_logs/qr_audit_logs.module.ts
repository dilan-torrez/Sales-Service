import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { QrAuditLog } from './entities/qr-audit-log.entity';
import { QrAuditLogsMessagesController } from './qr_audit_logs.controller';
import { QrAuditLogsService } from './qr_audit_logs.service';

@Module({
  imports: [TypeOrmModule.forFeature([QrAuditLog])],
  controllers: [QrAuditLogsMessagesController],
  providers: [QrAuditLogsService],
  exports: [QrAuditLogsService],
})
export class QrAuditLogsModule {}
