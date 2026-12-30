import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { VouchersService } from './vouchers.service';
import { CreateVoucherDto } from './dto';

@Controller()
export class VouchersMessagesController {
  constructor(private readonly vouchersService: VouchersService) {}

  @MessagePattern('sales.vouchers.findAll')
  findAll() {
    return this.vouchersService.findAllVouchers();
  }

  @MessagePattern('sales.vouchers.findOne')
  findOne(@Payload() data: { id: number }) {
    return this.vouchersService.findOneVoucher(Number(data.id));
  }

  @MessagePattern('sales.vouchers.create')
  create(@Payload() data: CreateVoucherDto) {
    return this.vouchersService.createVoucher(Number(data.saleId));
  }

  @MessagePattern('sales.voucherPdf')
  voucherPdf(@Payload() data: { saleId: number }) {
    return this.vouchersService.voucherPdf(Number(data.saleId));
  }
}
