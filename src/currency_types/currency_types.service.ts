import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CurrencyType } from './entities/currency-type.entity';
import { ServiceResponse } from '../common/interfaces/service-response.interface';

@Injectable()
export class CurrencyTypesService {
  private readonly logger = new Logger(CurrencyTypesService.name);

  constructor(
    @InjectRepository(CurrencyType)
    private readonly currencyTypeRepository: Repository<CurrencyType>,
  ) {}

  async findAllCurrencyTypes(): Promise<ServiceResponse<CurrencyType[]>> {
    return this.run(
      () => this.currencyTypeRepository.find({ order: { id: 'ASC' } }),
      'Tipos de moneda obtenidos correctamente',
    );
  }

  async findOneCurrencyType(id: number): Promise<ServiceResponse<CurrencyType>> {
    return this.run(async () => {
      const currency = await this.currencyTypeRepository.findOneBy({ id });
      if (!currency) {
        throw new Error(`Tipo de moneda ${id} no encontrado`);
      }
      return currency;
    }, 'Tipo de moneda obtenido correctamente');
  }

  async createCurrencyType(data: {
    name: string;
    shortname: string;
    symbol?: string;
    isActive?: boolean;
  }): Promise<ServiceResponse<CurrencyType>> {
    return this.run(async () => {
      const currency = this.currencyTypeRepository.create({
        name: data.name,
        shortname: data.shortname,
        symbol: data.symbol,
        isActive: data.isActive ?? true,
      });
      return this.currencyTypeRepository.save(currency);
    }, 'Tipo de moneda creado correctamente');
  }

  async updateCurrencyType(
    id: number,
    data: { name?: string; shortname?: string; symbol?: string; isActive?: boolean },
  ): Promise<ServiceResponse<CurrencyType>> {
    return this.run(async () => {
      const currency = await this.currencyTypeRepository.findOneBy({ id });
      if (!currency) {
        throw new Error(`Tipo de moneda ${id} no encontrado`);
      }
      if (data.name !== undefined) currency.name = data.name;
      if (data.shortname !== undefined) currency.shortname = data.shortname;
      if (data.symbol !== undefined) currency.symbol = data.symbol;
      if (data.isActive !== undefined) currency.isActive = data.isActive;
      return this.currencyTypeRepository.save(currency);
    }, 'Tipo de moneda actualizado correctamente');
  }

  async deleteCurrencyType(id: number): Promise<ServiceResponse<{ id: number }>> {
    return this.run(async () => {
      const result = await this.currencyTypeRepository.delete(id);
      if (!result.affected) {
        throw new Error(`Tipo de moneda ${id} no encontrado`);
      }
      return { id };
    }, 'Tipo de moneda eliminado correctamente');
  }

  // -------------------------------------------------------------------------
  // Tipos de pago
  // -------------------------------------------------------------------------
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
