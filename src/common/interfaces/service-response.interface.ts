export interface ServiceResponse<T> {
  error: boolean;
  message: string;
  data: T | null;
}
