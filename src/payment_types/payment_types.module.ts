import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PaymentType } from './entities/payment-type.entity';
import { PaymentTypesMessagesController } from './payment_types.controller';
import { PaymentTypesService } from './payment_types.service';

@Module({
  imports: [TypeOrmModule.forFeature([PaymentType])],
  controllers: [PaymentTypesMessagesController],
  providers: [PaymentTypesService],
})
export class PaymentTypesModule {}
