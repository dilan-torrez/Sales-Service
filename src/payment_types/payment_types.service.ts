import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PaymentType } from './entities/payment-type.entity';
import { ServiceResponse } from '../common/interfaces/service-response.interface';

@Injectable()
export class PaymentTypesService {
  private readonly logger = new Logger(PaymentTypesService.name);

  constructor(
    @InjectRepository(PaymentType)
    private readonly paymentTypeRepository: Repository<PaymentType>,
  ) {}

  async findAllPaymentTypes(): Promise<ServiceResponse<PaymentType[]>> {
    return this.run(
      () => this.paymentTypeRepository.find({ order: { id: 'ASC' } }),
      'Tipos de pago obtenidos correctamente',
    );
  }

  async findOnePaymentType(id: number): Promise<ServiceResponse<PaymentType>> {
    return this.run(async () => {
      const payment = await this.paymentTypeRepository.findOneBy({ id });
      if (!payment) {
        throw new Error(`Tipo de pago ${id} no encontrado`);
      }
      return payment;
    }, 'Tipo de pago obtenido correctamente');
  }

  async createPaymentType(data: {
    name: string;
    shortname: string;
    isActive?: boolean;
  }): Promise<ServiceResponse<PaymentType>> {
    return this.run(async () => {
      const payment = this.paymentTypeRepository.create({
        name: data.name,
        shortname: data.shortname,
        isActive: data.isActive ?? true,
      });
      return this.paymentTypeRepository.save(payment);
    }, 'Tipo de pago creado correctamente');
  }

  async updatePaymentType(
    id: number,
    data: { name?: string; shortname?: string; isActive?: boolean },
  ): Promise<ServiceResponse<PaymentType>> {
    return this.run(async () => {
      const payment = await this.paymentTypeRepository.findOneBy({ id });
      if (!payment) {
        throw new Error(`Tipo de pago ${id} no encontrado`);
      }
      if (data.name !== undefined) payment.name = data.name;
      if (data.shortname !== undefined) payment.shortname = data.shortname;
      if (data.isActive !== undefined) payment.isActive = data.isActive;
      return this.paymentTypeRepository.save(payment);
    }, 'Tipo de pago actualizado correctamente');
  }

  async deletePaymentType(id: number): Promise<ServiceResponse<{ id: number }>> {
    return this.run(async () => {
      const result = await this.paymentTypeRepository.delete(id);
      if (!result.affected) {
        throw new Error(`Tipo de pago ${id} no encontrado`);
      }
      return { id };
    }, 'Tipo de pago eliminado correctamente');
  }

  // -------------------------------------------------------------------------
  // Unidades institucionales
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
