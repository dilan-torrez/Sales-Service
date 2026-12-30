import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { UnitInstitutionsService } from './unit_institutions.service';
import { CreateUnitInstitutionDto } from './dto';

@Controller()
export class UnitInstitutionsMessagesController {
  constructor(private readonly unitInstitutionsService: UnitInstitutionsService) {}

  @MessagePattern('sales.unitInstitutions.findAll')
  findAll() {
    return this.unitInstitutionsService.findAllUnitInstitutions();
  }

  @MessagePattern('sales.unitInstitutions.findOne')
  findOne(@Payload() data: { id: number }) {
    return this.unitInstitutionsService.findOneUnitInstitution(Number(data.id));
  }

  @MessagePattern('sales.unitInstitutions.create')
  create(@Payload() data: CreateUnitInstitutionDto) {
    return this.unitInstitutionsService.createUnitInstitution(data);
  }

  @MessagePattern('sales.unitInstitutions.delete')
  delete(@Payload() data: { id: number }) {
    return this.unitInstitutionsService.deleteUnitInstitution(Number(data.id));
  }
}
