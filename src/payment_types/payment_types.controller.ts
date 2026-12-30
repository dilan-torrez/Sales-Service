import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { PaymentTypesService } from './payment_types.service';
import { CreatePaymentTypeDto } from './dto';

@Controller()
export class PaymentTypesMessagesController {
  constructor(private readonly paymentTypesService: PaymentTypesService) {}

  @MessagePattern('sales.paymentTypes.findAll')
  findAll() {
    return this.paymentTypesService.findAllPaymentTypes();
  }

  @MessagePattern('sales.paymentTypes.findOne')
  findOne(@Payload() data: { id: number }) {
    return this.paymentTypesService.findOnePaymentType(Number(data.id));
  }

  @MessagePattern('sales.paymentTypes.create')
  create(@Payload() data: CreatePaymentTypeDto) {
    return this.paymentTypesService.createPaymentType(data);
  }

  @MessagePattern('sales.paymentTypes.delete')
  delete(@Payload() data: { id: number }) {
    return this.paymentTypesService.deletePaymentType(Number(data.id));
  }
}
