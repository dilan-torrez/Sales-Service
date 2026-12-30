import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { ProductsService } from './products.service';
import { CreateProductDto, FindProductsDto } from './dto';

@Controller()
export class ProductsMessagesController {
  constructor(private readonly productsService: ProductsService) {}

  @MessagePattern('sales.products.findAll')
  findAll(@Payload() filters: FindProductsDto) {
    return this.productsService.findAllProducts(filters ?? {});
  }

  @MessagePattern('sales.products.findOne')
  findOne(@Payload() data: { id: number }) {
    return this.productsService.findOneProduct(Number(data.id));
  }

  @MessagePattern('sales.products.create')
  create(@Payload() data: CreateProductDto) {
    return this.productsService.createProduct(data);
  }

  @MessagePattern('sales.products.delete')
  delete(@Payload() data: { id: number }) {
    return this.productsService.deleteProduct(Number(data.id));
  }
}
