import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UnitInstitution } from './entities/unit-institution.entity';
import { UnitInstitutionsMessagesController } from './unit_institutions.controller';
import { UnitInstitutionsService } from './unit_institutions.service';

@Module({
  imports: [TypeOrmModule.forFeature([UnitInstitution])],
  controllers: [UnitInstitutionsMessagesController],
  providers: [UnitInstitutionsService],
})
export class UnitInstitutionsModule {}
