import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Product } from '../products/entities/product.entity';
import { CurrencyType } from '../currency_types/entities/currency-type.entity';
import { PaymentType } from '../payment_types/entities/payment-type.entity';
import { UnitInstitution } from '../unit_institutions/entities/unit-institution.entity';
import { Sale } from './entities/sale.entity';
import { SaleState } from './enums/sale-state.enum';
import { ServiceResponse } from '../common/interfaces/service-response.interface';

export interface CreateSaleInput {
  productId: number;
  currencyTypeId: number;
  paymentTypeId: number;
  unitInstitutionId?: number;
  financialEntityId?: number;
  personNup: string;
  personId: number;
  personUuid: string;
  personFullName: string;
  personPhone?: string;
  personIdentityCard: string;
  personAccountNumber?: string;
  accountNumber?: string;
  bankReceiptNumber?: string;
  clientName: string;
  clientIdentityCard?: string;
  pathFile?: string;
  createdBy?: string;
}
export interface UpdateSaleInput {
  paymentTypeId?: number;
  accountNumber?: string;
  bankReceiptNumber?: string;
  clientName?: string;
  clientIdentityCard?: string;
  pathFile?: string;
  state?: SaleState;
  updatedBy?: string;
}
const BANK_PAYMENT_SHORTNAMES = ['BANK_DEPOSIT'];

@Injectable()
export class SalesService {
  private readonly logger = new Logger(SalesService.name);

  constructor(
    @InjectRepository(Product)
    private readonly productRepository: Repository<Product>,
    @InjectRepository(CurrencyType)
    private readonly currencyTypeRepository: Repository<CurrencyType>,
    @InjectRepository(PaymentType)
    private readonly paymentTypeRepository: Repository<PaymentType>,
    @InjectRepository(UnitInstitution)
    private readonly unitInstitutionRepository: Repository<UnitInstitution>,
    @InjectRepository(Sale)
    private readonly saleRepository: Repository<Sale>,
  ) {}

  async createSale(data: CreateSaleInput): Promise<ServiceResponse<Sale>> {
    return this.run(async () => {
      const product = await this.productRepository.findOneBy({ id: data.productId });
      if (!product) {
        throw new Error(`Producto ${data.productId} no encontrado`);
      }
      if (!product.isValid) {
        throw new Error('El producto seleccionado no está vigente');
      }

      const currency = await this.currencyTypeRepository.findOneBy({
        id: data.currencyTypeId,
      });
      if (!currency) {
        throw new Error(`Tipo de moneda ${data.currencyTypeId} no encontrado`);
      }
      if (!currency.isActive) {
        throw new Error(`Tipo de moneda ${currency.shortname} inactivo`);
      }

      const payment = await this.paymentTypeRepository.findOneBy({
        id: data.paymentTypeId,
      });
      if (!payment) {
        throw new Error(`Tipo de pago ${data.paymentTypeId} no encontrado`);
      }
      if (!payment.isActive) {
        throw new Error(`Tipo de pago ${payment.name} inactivo`);
      }

      if (data.unitInstitutionId !== undefined && data.unitInstitutionId !== product.unitInstitutionId) {
        throw new Error(
          'La unidad institucional está definida por el producto y no puede cambiarse',
        );
      }

      const unit = await this.unitInstitutionRepository.findOneBy({
        id: product.unitInstitutionId,
      });
      if (!unit) {
        throw new Error(`Unidad institucional ${product.unitInstitutionId} no encontrada`);
      }

      if (unit.currencyTypeId !== data.currencyTypeId) {
        throw new Error(
          'La moneda de la venta no coincide con la moneda de la unidad institucional',
        );
      }

      const financialEntityId =
        data.financialEntityId ?? unit.financialEntityId;

      if (financialEntityId !== unit.financialEntityId) {
        throw new Error(
          'La entidad financiera no coincide con la configurada en la unidad institucional',
        );
      }

      if (
        BANK_PAYMENT_SHORTNAMES.includes(payment.shortname) &&
        !data.bankReceiptNumber?.trim()
      ) {
        throw new Error(
          `El número de comprobante bancario es obligatorio para el tipo de pago ${payment.shortname}`,
        );
      }

      if (!data.personNup?.trim()) {
        throw new Error('El NUP del afiliado es obligatorio');
      }

      if (!data.clientName?.trim()) {
        throw new Error('clientName es obligatorio');
      }

      const sale = this.saleRepository.create({
        productId: product.id,
        currencyTypeId: currency.id,
        paymentTypeId: payment.id,
        unitInstitutionId: unit.id,
        financialEntityId,
        personNup: data.personNup,
        personId: data.personId,
        personUuid: data.personUuid,
        personFullName: data.personFullName,
        personPhone: this.normalizePhone(data.personPhone),
        personIdentityCard: data.personIdentityCard,
        personAccountNumber: data.personAccountNumber,
        accountNumber: data.accountNumber,
        bankReceiptNumber: data.bankReceiptNumber?.trim() || undefined,
        clientName: data.clientName,
        clientIdentityCard: data.clientIdentityCard,
        pathFile: data.pathFile,
        state:
          payment.shortname === 'QR'
            ? SaleState.PENDIENTE
            : SaleState.PAGADO,
        createdBy: data.createdBy || 'system',
      });

      const saved = await this.saleRepository.save(sale);
      const loaded = await this.saleRepository.findOneBy({ id: saved.id });
      if (!loaded) {
        throw new Error('La venta fue creada pero no se pudo recuperar');
      }
      return loaded;
    }, 'Venta creada correctamente');
  }

  async findAllSales(filters: {
    state?: SaleState;
    productId?: number;
    personNup?: string;
    personId?: number;
    paymentTypeId?: number;
    code?: string;
    gestion?: string;
  }): Promise<ServiceResponse<Sale[]>> {
    return this.run(async () => {
      const query = this.saleRepository.createQueryBuilder('sale');

      if (filters.state) {
        query.andWhere('sale.state = :state', { state: filters.state });
      }
      if (filters.productId) {
        query.andWhere('sale.product_id = :productId', {
          productId: filters.productId,
        });
      }
      if (filters.personNup) {
        query.andWhere('sale.person_nup = :personNup', {
          personNup: filters.personNup,
        });
      }
      if (filters.personId) {
        query.andWhere('sale.person_id = :personId', {
          personId: filters.personId,
        });
      }
      if (filters.paymentTypeId) {
        query.andWhere('sale.payment_type_id = :paymentTypeId', {
          paymentTypeId: filters.paymentTypeId,
        });
      }
      if (filters.code) {
        query.andWhere('sale.code = :code', { code: filters.code });
      }
      if (filters.gestion) {
        query.andWhere('sale.gestion = :gestion', { gestion: filters.gestion });
      }

      return query.orderBy('sale.id', 'DESC').getMany();
    }, 'Ventas obtenidas correctamente');
  }

  async findOneSale(id: number): Promise<ServiceResponse<Sale>> {
    return this.run(async () => {
      const sale = await this.saleRepository.findOneBy({ id });
      if (!sale) {
        throw new Error(`Venta ${id} no encontrada`);
      }
      return sale;
    }, 'Venta obtenida correctamente');
  }

  async updateSale(
    id: number,
    data: UpdateSaleInput,
  ): Promise<ServiceResponse<Sale>> {
    return this.run(async () => {
      return this.saleRepository.manager.transaction(async (manager) => {
        const saleRepository = manager.getRepository(Sale);
        const sale = await saleRepository.findOneBy({ id });
        if (!sale) {
          throw new Error(`Venta ${id} no encontrada`);
        }

        let finalPayment = await manager
          .getRepository(PaymentType)
          .findOneBy({ id: sale.paymentTypeId });
        if (!finalPayment) {
          throw new Error(`Tipo de pago ${sale.paymentTypeId} no encontrado`);
        }

        if (data.paymentTypeId !== undefined) {
          finalPayment = await manager
            .getRepository(PaymentType)
            .findOneBy({ id: data.paymentTypeId });
          if (!finalPayment) {
            throw new Error(`Tipo de pago ${data.paymentTypeId} no encontrado`);
          }
          if (!finalPayment.isActive) {
            throw new Error(`Tipo de pago ${finalPayment.name} inactivo`);
          }
          sale.paymentTypeId = finalPayment.id;
        }

        const isQr = finalPayment.shortname === 'QR';

        if (data.state !== undefined && data.state !== sale.state) {
          const validTransition = isQr
            ? sale.state === SaleState.PENDIENTE &&
              [SaleState.PAGADO, SaleState.EXPIRADO].includes(data.state)
            : sale.state === SaleState.PENDIENTE &&
              data.state === SaleState.PAGADO;

          if (!validTransition) {
            throw new Error(
              `Transición de estado no permitida: ${sale.state} → ${data.state}`,
            );
          }
          sale.state = data.state;
        }

        if (!isQr && sale.state === SaleState.PENDIENTE) {
          throw new Error(
            'Los pagos que no son QR no pueden quedar en estado PENDIENTE',
          );
        }

        if (data.accountNumber !== undefined) {
          sale.accountNumber = data.accountNumber;
        }
        if (data.bankReceiptNumber !== undefined) {
          sale.bankReceiptNumber = data.bankReceiptNumber;
        }
        if (data.clientName !== undefined) {
          if (!data.clientName.trim()) {
            throw new Error('clientName no puede estar vacío');
          }
          sale.clientName = data.clientName;
        }
        if (data.clientIdentityCard !== undefined) {
          sale.clientIdentityCard = data.clientIdentityCard;
        }
        if (data.pathFile !== undefined) {
          sale.pathFile = data.pathFile;
        }
        if (data.updatedBy !== undefined) {
          sale.updatedBy = data.updatedBy;
        }

        if (
          BANK_PAYMENT_SHORTNAMES.includes(finalPayment.shortname) &&
          !sale.bankReceiptNumber?.trim()
        ) {
          throw new Error(
            `El número de comprobante bancario es obligatorio para el tipo de pago ${finalPayment.shortname}`,
          );
        }

        await saleRepository.save(sale);
        const loaded = await saleRepository.findOneBy({ id });
        if (!loaded) {
          throw new Error('La venta fue actualizada pero no se pudo recuperar');
        }
        return loaded;
      });
    }, 'Venta actualizada correctamente');
  }
  async findProductSalesByUnit(): Promise<ServiceResponse<any[]>> {
    return this.run(
      () =>
        this.saleRepository.query(
          `SELECT * FROM sales.v_product_sales_by_unit
           ORDER BY unit_institution_name, product_name, gestion`,
        ),
      'Reporte de productos vendidos por unidad obtenido correctamente',
    );
  }
  async findSalesWithCorrelatives(): Promise<ServiceResponse<any[]>> {
    return this.run(
      () =>
        this.saleRepository.query(
          `SELECT * FROM sales.v_sales_with_correlatives
           ORDER BY sale_id DESC`,
        ),
      'Ventas con correlativos obtenidas correctamente',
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

  private normalizePhone(value?: string | null): string | undefined {
    const phone = String(value ?? '').split(',')[0].trim();
    return phone ? phone.slice(0, 30) : undefined;
  }
}
