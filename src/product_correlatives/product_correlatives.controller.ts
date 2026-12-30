import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { ProductCorrelativesService } from './product_correlatives.service';
import { FindProductCorrelativeDto } from './dto';

@Controller()
export class ProductCorrelativesMessagesController {
  constructor(private readonly productCorrelativesService: ProductCorrelativesService) {}

  @MessagePattern('sales.productCorrelatives.findAll')
  findAll(@Payload() filters: FindProductCorrelativeDto) {
    return this.productCorrelativesService.findAllProductCorrelatives(filters);
  }
}
