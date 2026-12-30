import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UnitInstitution } from './entities/unit-institution.entity';
import { ServiceResponse } from '../common/interfaces/service-response.interface';

@Injectable()
export class UnitInstitutionsService {
  private readonly logger = new Logger(UnitInstitutionsService.name);

  constructor(
    @InjectRepository(UnitInstitution)
    private readonly unitInstitutionRepository: Repository<UnitInstitution>,
  ) {}

  async findAllUnitInstitutions(): Promise<ServiceResponse<UnitInstitution[]>> {
    return this.run(
      () => this.unitInstitutionRepository.find({ order: { id: 'ASC' } }),
      'Unidades institucionales obtenidas correctamente',
    );
  }

  async findOneUnitInstitution(id: number): Promise<ServiceResponse<UnitInstitution>> {
    return this.run(async () => {
      const unit = await this.unitInstitutionRepository.findOneBy({ id });
      if (!unit) {
        throw new Error(`Unidad institucional ${id} no encontrada`);
      }
      return unit;
    }, 'Unidad institucional obtenida correctamente');
  }

  async createUnitInstitution(data: {
    name: string;
    shortname: string;
    financialEntityId: number;
    accountId: number;
    currencyTypeId: number;
  }): Promise<ServiceResponse<UnitInstitution>> {
    return this.run(async () => {
      const unit = this.unitInstitutionRepository.create({
        name: data.name,
        shortname: data.shortname,
        financialEntityId: data.financialEntityId,
        accountId: data.accountId,
        currencyTypeId: data.currencyTypeId,
      });
      return this.unitInstitutionRepository.save(unit);
    }, 'Unidad institucional creada correctamente');
  }

  async updateUnitInstitution(
    id: number,
    data: {
      name?: string;
      shortname?: string;
      financialEntityId?: number;
      accountId?: number;
      currencyTypeId?: number;
    },
  ): Promise<ServiceResponse<UnitInstitution>> {
    return this.run(async () => {
      const unit = await this.unitInstitutionRepository.findOneBy({ id });
      if (!unit) {
        throw new Error(`Unidad institucional ${id} no encontrada`);
      }
      if (data.name !== undefined) unit.name = data.name;
      if (data.shortname !== undefined) unit.shortname = data.shortname;
      if (data.financialEntityId !== undefined)
        unit.financialEntityId = data.financialEntityId;
      if (data.accountId !== undefined) unit.accountId = data.accountId;
      if (data.currencyTypeId !== undefined)
        unit.currencyTypeId = data.currencyTypeId;
      return this.unitInstitutionRepository.save(unit);
    }, 'Unidad institucional actualizada correctamente');
  }

  async deleteUnitInstitution(id: number): Promise<ServiceResponse<{ id: number }>> {
    return this.run(async () => {
      const unit = await this.unitInstitutionRepository.findOneBy({ id });
      if (!unit) {
        throw new Error(`Unidad institucional ${id} no encontrada`);
      }
      await this.unitInstitutionRepository.softDelete(id);
      return { id };
    }, 'Unidad institucional eliminada correctamente');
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
