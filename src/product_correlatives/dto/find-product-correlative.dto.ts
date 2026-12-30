import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString } from 'class-validator';

export class FindProductCorrelativeDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  saleId?: number;

  @IsOptional()
  @IsString()
  productCode?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  unitInstitutionId?: number;
}
