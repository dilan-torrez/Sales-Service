import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Product } from '../products/entities/product.entity';
import { CurrencyType } from '../currency_types/entities/currency-type.entity';
import { PaymentType } from '../payment_types/entities/payment-type.entity';
import { UnitInstitution } from '../unit_institutions/entities/unit-institution.entity';
import { Sale } from './entities/sale.entity';
import { SalesMessagesController } from './sales.controller';
import { SalesService } from './sales.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Sale,
      Product,
      CurrencyType,
      PaymentType,
      UnitInstitution,
    ]),
  ],
  controllers: [SalesMessagesController],
  providers: [SalesService],
})
export class SalesModule {}
