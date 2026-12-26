import { IsIn, IsOptional } from 'class-validator'

/**
 * Failures that the gateway makes on purpose:
 * - duplicate-webhook: sends the same event twice.
 * - timeout: takes the money, then drops the connection and sends no webhook.
 * - underpay: takes half of the amount, but still reports the payment as paid.
 */
export const FAULTS = ['duplicate-webhook', 'timeout', 'underpay'] as const
export type Fault = (typeof FAULTS)[number]

export class PayDto {
  @IsOptional()
  @IsIn(FAULTS)
  fault?: Fault
}
