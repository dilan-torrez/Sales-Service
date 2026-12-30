import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Voucher } from './entities/voucher.entity';
import { VoucherCorrelative } from '../voucher_correlatives/entities/voucher-correlative.entity';
import { ProductCorrelative } from '../product_correlatives/entities/product-correlative.entity';
import { Sale } from '../sales/entities/sale.entity';
import { Product } from '../products/entities/product.entity';
import { UnitInstitution } from '../unit_institutions/entities/unit-institution.entity';
import { PaymentType } from '../payment_types/entities/payment-type.entity';
import { CurrencyType } from '../currency_types/entities/currency-type.entity';
import { VouchersMessagesController } from './vouchers.controller';
import { VouchersService } from './vouchers.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Voucher,
      VoucherCorrelative,
      ProductCorrelative,
      Sale,
      Product,
      UnitInstitution,
      PaymentType,
      CurrencyType,
    ]),
  ],
  controllers: [VouchersMessagesController],
  providers: [VouchersService],
})
export class VouchersModule {}
