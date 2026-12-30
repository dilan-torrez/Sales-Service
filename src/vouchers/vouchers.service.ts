import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Voucher } from './entities/voucher.entity';
import { VoucherCorrelative } from '../voucher_correlatives/entities/voucher-correlative.entity';
import { ProductCorrelative } from '../product_correlatives/entities/product-correlative.entity';
import { Sale } from '../sales/entities/sale.entity';
import { Product } from '../products/entities/product.entity';
import { UnitInstitution } from '../unit_institutions/entities/unit-institution.entity';
import { PaymentType } from '../payment_types/entities/payment-type.entity';
import { CurrencyType } from '../currency_types/entities/currency-type.entity';
import { SaleState } from '../sales/enums/sale-state.enum';
import { ServiceResponse } from '../common/interfaces/service-response.interface';

@Injectable()
export class VouchersService {
  private readonly logger = new Logger(VouchersService.name);

  constructor(
    @InjectRepository(Voucher)
    private readonly voucherRepository: Repository<Voucher>,
    @InjectRepository(VoucherCorrelative)
    private readonly voucherCorrelativeRepository: Repository<VoucherCorrelative>,
    @InjectRepository(ProductCorrelative)
    private readonly productCorrelativeRepository: Repository<ProductCorrelative>,
    @InjectRepository(Sale)
    private readonly saleRepository: Repository<Sale>,
    @InjectRepository(Product)
    private readonly productRepository: Repository<Product>,
    @InjectRepository(UnitInstitution)
    private readonly unitInstitutionRepository: Repository<UnitInstitution>,
    @InjectRepository(PaymentType)
    private readonly paymentTypeRepository: Repository<PaymentType>,
    @InjectRepository(CurrencyType)
    private readonly currencyTypeRepository: Repository<CurrencyType>,
  ) {}

  async findAllVouchers(): Promise<ServiceResponse<Voucher[]>> {
    return this.run(
      () => this.voucherRepository.find({ order: { id: 'DESC' } }),
      'Vouchers obtenidos correctamente',
    );
  }

  async findOneVoucher(id: number): Promise<ServiceResponse<Voucher>> {
    return this.run(async () => {
      const voucher = await this.voucherRepository.findOneBy({ id });
      if (!voucher) {
        throw new Error(`Voucher ${id} no encontrado`);
      }
      return voucher;
    }, 'Voucher obtenido correctamente');
  }

  async createVoucher(saleId: number): Promise<ServiceResponse<Voucher>> {
    return this.run(async () => {
      const sale = await this.saleRepository.findOneBy({ id: saleId });
      if (!sale) {
        throw new Error(`Venta ${saleId} no encontrada`);
      }
      if (sale.state !== SaleState.PAGADO) {
        throw new Error('El voucher solo se puede emitir para una venta pagada');
      }

      const correlative = await this.voucherCorrelativeRepository.findOneBy({
        saleId,
      });
      if (!correlative) {
        throw new Error(
          `No existe correlativo de voucher para la venta ${saleId}`,
        );
      }

      const existing = await this.voucherRepository.findOneBy({
        voucherCorrelativeId: correlative.id,
      });
      if (existing) {
        throw new Error(`La venta ${saleId} ya tiene voucher`);
      }

      const voucher = this.voucherRepository.create({
        voucherCorrelativeId: correlative.id,
      });
      const saved = await this.voucherRepository.save(voucher);
      const loaded = await this.voucherRepository.findOneBy({ id: saved.id });
      if (!loaded) {
        throw new Error('El voucher fue creado pero no se pudo recuperar');
      }
      return loaded;
    }, 'Voucher creado correctamente');
  }
  async voucherPdf(saleId: number): Promise<ServiceResponse<any>> {
    return this.run(async () => {
      const sale = await this.saleRepository.findOneBy({ id: saleId });
      if (!sale) {
        throw new Error(`Venta ${saleId} no encontrada`);
      }

      const correlative = await this.voucherCorrelativeRepository.findOneBy({
        saleId,
      });
      if (!correlative) {
        throw new Error(`No existe correlativo de voucher para la venta ${saleId}`);
      }

      const voucher = await this.voucherRepository.findOneBy({
        voucherCorrelativeId: correlative.id,
      });
      if (!voucher) {
        throw new Error(`No se encontró el voucher de la venta ${saleId}`);
      }

      const [product, unit, paymentType, currencyType, productCorrelative] =
        await Promise.all([
        this.productRepository.findOneBy({ id: sale.productId }),
        this.unitInstitutionRepository.findOneBy({
          id: sale.unitInstitutionId,
        }),
        this.paymentTypeRepository.findOneBy({ id: sale.paymentTypeId }),
        this.currencyTypeRepository.findOneBy({ id: sale.currencyTypeId }),
        this.productCorrelativeRepository.findOneBy({ saleId }),
      ]);

      if (!product) {
        throw new Error(`Producto ${sale.productId} no encontrado`);
      }
      if (!unit) {
        throw new Error(
          `Unidad institucional ${sale.unitInstitutionId} no encontrada`,
        );
      }

      const total = Number(voucher.amount ?? product.price).toFixed(2);
      const price = Number(product.price).toFixed(2);
      const principalCi = this.normalizeDocument(sale.personIdentityCard);
      const payerCi = this.normalizeDocument(sale.clientIdentityCard);

      return {
        sale: {
          id: sale.id,
          code: sale.code,
          state: sale.state,
          personId: sale.personId,
          receptionist: sale.createdBy,
          createdAt: sale.createdAt,
          gestion: sale.gestion,
          folderNumber: productCorrelative?.correlativeNumber ?? null,
          bankReceiptNumber: sale.bankReceiptNumber ?? null,
        },
        principalCustomer: {
          fullName: sale.personFullName,
          identityCard: sale.personIdentityCard,
          nup: sale.personNup,
        },
        payer: {
          customer: sale.clientName,
          identityCardCustomer: sale.clientIdentityCard,
          isThirdParty: Boolean(
            principalCi && payerCi && principalCi !== payerCi,
          ),
        },
        voucher: {
          id: voucher.id,
          code: voucher.code,
          unitInstitutionId: sale.unitInstitutionId,
          receiptNumber: voucher.code,
          description: product.name,
          paymentTypeState: sale.state,
          depositDate: voucher.createdAt,
          paymentLocation: unit.name,
          createdAt: voucher.createdAt,
          total,
        },
        payment: {
          type: paymentType
            ? { name: paymentType.name, shortened: paymentType.shortname }
            : null,
        },
        currency: {
          symbol: currencyType?.symbol ?? currencyType?.shortname ?? 'Bs.',
        },
        products: [
          {
            productId: product.id,
            name: product.name,
            groupName: '',
            fileNumbers: [],
            amount: 1,
            price,
            total,
          },
        ],
        totals: {
          productCount: 1,
          quantity: 1,
          amount: total,
        },
        metadata: {
          source: 'Sales-Service',
          generatedFor: 'voucher',
          generatedAt: new Date().toISOString(),
        },
      };
    }, 'Detalle de venta para voucher obtenido correctamente');
  }

  private normalizeDocument(value: string | null | undefined): string {
    return String(value ?? '')
      .replace(/[^a-zA-Z0-9]/g, '')
      .toUpperCase();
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
