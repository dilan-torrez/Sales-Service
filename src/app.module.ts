import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CommonModule } from './common/common.module';
import { DatabaseModule } from './database/database.module';
import { ProductsModule } from './products/products.module';
import { CurrencyTypesModule } from './currency_types/currency_types.module';
import { PaymentTypesModule } from './payment_types/payment_types.module';
import { UnitInstitutionsModule } from './unit_institutions/unit_institutions.module';
import { SalesModule } from './sales/sales.module';
import { VouchersModule } from './vouchers/vouchers.module';
import { ProductCorrelativesModule } from './product_correlatives/product_correlatives.module';
import { VoucherCorrelativesModule } from './voucher_correlatives/voucher_correlatives.module';
import { QrPaymentsModule } from './qr_payments/qr_payments.module';
import { QrAuditLogsModule } from './qr_audit_logs/qr_audit_logs.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    DatabaseModule,
    CommonModule,
    ProductsModule,
    CurrencyTypesModule,
    PaymentTypesModule,
    UnitInstitutionsModule,
    SalesModule,
    VouchersModule,
    ProductCorrelativesModule,
    VoucherCorrelativesModule,
    QrPaymentsModule,
    QrAuditLogsModule,
  ],
  controllers: [],
  providers: [],
})
export class AppModule {}
