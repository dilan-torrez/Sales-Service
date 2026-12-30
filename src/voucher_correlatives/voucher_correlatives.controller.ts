import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { VoucherCorrelativesService } from './voucher_correlatives.service';
import { FindVoucherCorrelativeDto } from './dto';

@Controller()
export class VoucherCorrelativesMessagesController {
  constructor(private readonly voucherCorrelativesService: VoucherCorrelativesService) {}

  @MessagePattern('sales.voucherCorrelatives.findAll')
  findAll(@Payload() filters: FindVoucherCorrelativeDto) {
    return this.voucherCorrelativesService.findAllVoucherCorrelatives(filters);
  }
}
