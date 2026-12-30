import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CurrencyType } from './entities/currency-type.entity';
import { CurrencyTypesMessagesController } from './currency_types.controller';
import { CurrencyTypesService } from './currency_types.service';

@Module({
  imports: [TypeOrmModule.forFeature([CurrencyType])],
  controllers: [CurrencyTypesMessagesController],
  providers: [CurrencyTypesService],
})
export class CurrencyTypesModule {}
