import { IsBoolean, IsOptional } from 'class-validator';

export class FindProductsDto {
  @IsOptional()
  @IsBoolean()
  isValid?: boolean;
}
