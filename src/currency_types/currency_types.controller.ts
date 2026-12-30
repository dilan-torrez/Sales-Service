import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { CurrencyTypesService } from './currency_types.service';
import { CreateCurrencyTypeDto } from './dto';

@Controller()
export class CurrencyTypesMessagesController {
  constructor(private readonly currencyTypesService: CurrencyTypesService) {}

  @MessagePattern('sales.currencyTypes.findAll')
  findAll() {
    return this.currencyTypesService.findAllCurrencyTypes();
  }

  @MessagePattern('sales.currencyTypes.findOne')
  findOne(@Payload() data: { id: number }) {
    return this.currencyTypesService.findOneCurrencyType(Number(data.id));
  }

  @MessagePattern('sales.currencyTypes.create')
  create(@Payload() data: CreateCurrencyTypeDto) {
    return this.currencyTypesService.createCurrencyType(data);
  }

  @MessagePattern('sales.currencyTypes.delete')
  delete(@Payload() data: { id: number }) {
    return this.currencyTypesService.deleteCurrencyType(Number(data.id));
  }
}
