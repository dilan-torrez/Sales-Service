import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { SalesService } from './sales.service';
import { CreateSaleDto, FindSalesDto } from './dto';

@Controller()
export class SalesMessagesController {
  constructor(private readonly salesService: SalesService) {}

  @MessagePattern('sales.sales.findAll')
  findAll(@Payload() filters: FindSalesDto) {
    return this.salesService.findAllSales(filters ?? {});
  }

  @MessagePattern('sales.sales.findOne')
  findOne(@Payload() data: { id: number }) {
    return this.salesService.findOneSale(Number(data.id));
  }

  @MessagePattern('sales.sales.create')
  create(@Payload() data: CreateSaleDto) {
    return this.salesService.createSale(data);
  }

  @MessagePattern('sales.reports.byUnitProduct')
  reportByUnitProduct() {
    return this.salesService.findProductSalesByUnit();
  }

  @MessagePattern('sales.reports.salesWithCorrelatives')
  reportSalesWithCorrelatives() {
    return this.salesService.findSalesWithCorrelatives();
  }
}
