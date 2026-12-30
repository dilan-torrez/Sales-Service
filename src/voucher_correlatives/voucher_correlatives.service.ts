import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { VoucherCorrelative } from './entities/voucher-correlative.entity';
import { ServiceResponse } from '../common/interfaces/service-response.interface';

@Injectable()
export class VoucherCorrelativesService {
  private readonly logger = new Logger(VoucherCorrelativesService.name);

  constructor(
    @InjectRepository(VoucherCorrelative)
    private readonly voucherCorrelativeRepository: Repository<VoucherCorrelative>,
  ) {}

  async findAllVoucherCorrelatives(filters?: {
    saleId?: number;
    gestion?: string;
  }): Promise<ServiceResponse<VoucherCorrelative[]>> {
    return this.run(
      () =>
        this.voucherCorrelativeRepository.find({
          where: {
            ...(filters?.saleId !== undefined && { saleId: filters.saleId }),
            ...(filters?.gestion !== undefined && { gestion: filters.gestion }),
          },
          order: { id: 'DESC' },
        }),
      'Correlativos de vouchers obtenidos correctamente',
    );
  }
  private async run<T>(
    action: () => Promise<T>,
    successMessage: string,
  ): Promise<ServiceResponse<T>> {
    try {
      return {
        error: false,
        message: successMessage,
        data: await action(),
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Sales operation failed: ${message}`);
      return {
        error: true,
        message,
        data: null,
      };
    }
  }
}
