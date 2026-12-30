import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { VoucherCorrelative } from './entities/voucher-correlative.entity';
import { VoucherCorrelativesMessagesController } from './voucher_correlatives.controller';
import { VoucherCorrelativesService } from './voucher_correlatives.service';

@Module({
  imports: [TypeOrmModule.forFeature([VoucherCorrelative])],
  controllers: [VoucherCorrelativesMessagesController],
  providers: [VoucherCorrelativesService],
})
export class VoucherCorrelativesModule {}
