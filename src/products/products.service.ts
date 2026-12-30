import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Product } from './entities/product.entity';
import { UnitInstitution } from '../unit_institutions/entities/unit-institution.entity';
import { ServiceResponse } from '../common/interfaces/service-response.interface';

@Injectable()
export class ProductsService {
  private readonly logger = new Logger(ProductsService.name);

  constructor(
    @InjectRepository(Product)
    private readonly productRepository: Repository<Product>,
    @InjectRepository(UnitInstitution)
    private readonly unitInstitutionRepository: Repository<UnitInstitution>,
  ) {}

  async findAllProducts(filters?: {
    isValid?: boolean;
  }): Promise<ServiceResponse<Product[]>> {
    return this.run(
      () =>
        this.productRepository.find({
          where: filters?.isValid === undefined ? {} : { isValid: filters.isValid },
          order: { id: 'ASC' },
        }),
      'Productos obtenidos correctamente',
    );
  }

  async findOneProduct(id: number): Promise<ServiceResponse<Product>> {
    return this.run(async () => {
      const product = await this.productRepository.findOneBy({ id });
      if (!product) {
        throw new Error(`Producto ${id} no encontrado`);
      }
      return product;
    }, 'Producto obtenido correctamente');
  }

  async createProduct(data: {
    name: string;
    code: string;
    price: number;
    unitInstitutionId: number;
  }): Promise<ServiceResponse<Product>> {
    return this.run(async () => {
      const unit = await this.unitInstitutionRepository.findOneBy({
        id: data.unitInstitutionId,
      });
      if (!unit) {
        throw new Error(`Unidad institucional ${data.unitInstitutionId} no encontrada`);
      }

      const product = this.productRepository.create({
        name: data.name,
        code: data.code,
        price: data.price,
        unitInstitutionId: data.unitInstitutionId,
        isValid: true,
      });
      return this.productRepository.save(product);
    }, 'Producto creado correctamente');
  }

  async updateProduct(
    id: number,
    data: { name?: string; code?: string; price?: number },
  ): Promise<ServiceResponse<Product>> {
    return this.run(async () => {
      return this.productRepository.manager.transaction(async (manager) => {
        const productRepository = manager.getRepository(Product);
        const product = await productRepository.findOneBy({ id });
        if (!product) {
          throw new Error(`Producto ${id} no encontrado`);
        }
        if (!product.isValid) {
          throw new Error('No se puede editar una versión histórica de producto');
        }

        const nextPrice = data.price ?? product.price;
        const nextName = data.name ?? product.name;
        const nextCode = data.code ?? product.code;

        if (nextPrice !== product.price) {
          await productRepository.update(product.id, { isValid: false });
          const nextProduct = productRepository.create({
            name: nextName,
            code: nextCode,
            price: nextPrice,
            unitInstitutionId: product.unitInstitutionId,
            isValid: true,
          });
          return productRepository.save(nextProduct);
        }

        product.name = nextName;
        product.code = nextCode;
        return productRepository.save(product);
      });
    }, 'Producto actualizado correctamente');
  }

  async deleteProduct(id: number): Promise<ServiceResponse<{ id: number }>> {
    return this.run(async () => {
      const product = await this.productRepository.findOneBy({ id });
      if (!product) {
        throw new Error(`Producto ${id} no encontrado`);
      }
      if (!product.isValid) {
        return { id };
      }
      await this.productRepository.update(id, { isValid: false });
      return { id };
    }, 'Producto desactivado correctamente');
  }

  // -------------------------------------------------------------------------
  // Tipos de moneda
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
