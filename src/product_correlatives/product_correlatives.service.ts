import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ProductCorrelative } from './entities/product-correlative.entity';
import { ServiceResponse } from '../common/interfaces/service-response.interface';

@Injectable()
export class ProductCorrelativesService {
  private readonly logger = new Logger(ProductCorrelativesService.name);

  constructor(
    @InjectRepository(ProductCorrelative)
    private readonly productCorrelativeRepository: Repository<ProductCorrelative>,
  ) {}

  async findAllProductCorrelatives(filters?: {
    saleId?: number;
    productCode?: string;
    unitInstitutionId?: number;
  }): Promise<ServiceResponse<ProductCorrelative[]>> {
    return this.run(
      () =>
        this.productCorrelativeRepository.find({
          where: {
            ...(filters?.saleId !== undefined && { saleId: filters.saleId }),
            ...(filters?.productCode !== undefined && { productCode: filters.productCode }),
            ...(filters?.unitInstitutionId !== undefined && {
              unitInstitutionId: filters.unitInstitutionId,
            }),
          },
          order: { id: 'DESC' },
        }),
      'Correlativos de productos obtenidos correctamente',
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
