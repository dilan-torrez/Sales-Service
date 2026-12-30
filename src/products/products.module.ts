import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Product } from './entities/product.entity';
import { UnitInstitution } from '../unit_institutions/entities/unit-institution.entity';
import { ProductsMessagesController } from './products.controller';
import { ProductsService } from './products.service';

@Module({
  imports: [TypeOrmModule.forFeature([Product, UnitInstitution])],
  controllers: [ProductsMessagesController],
  providers: [ProductsService],
})
export class ProductsModule {}
