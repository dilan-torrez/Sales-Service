import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ProductCorrelative } from './entities/product-correlative.entity';
import { ProductCorrelativesMessagesController } from './product_correlatives.controller';
import { ProductCorrelativesService } from './product_correlatives.service';

@Module({
  imports: [TypeOrmModule.forFeature([ProductCorrelative])],
  controllers: [ProductCorrelativesMessagesController],
  providers: [ProductCorrelativesService],
})
export class ProductCorrelativesModule {}
