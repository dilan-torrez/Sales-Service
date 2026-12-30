import { ValueTransformer } from 'typeorm';

export const decimalTransformer: ValueTransformer = {
  to: (value: number | string) => value,
  from: (value: string) => (value === null ? null : Number(value)),
};
