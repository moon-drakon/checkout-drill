import { IsInt, IsString, Length, Max, Min } from 'class-validator'

export class CreatePaymentDto {
  @IsString()
  @Length(1, 64)
  orderId!: string

  /** 100 paisa = 1 taka. The limit is 10 lakh taka. */
  @IsInt()
  @Min(1)
  @Max(100_000_000)
  amountPaisa!: number

  @IsString()
  @Length(1, 500)
  webhookUrl!: string
}
