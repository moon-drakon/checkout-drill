import { BadRequestException, Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common'
import type { IncomingMessage } from 'node:http'
import { CreatePaymentDto } from './create-payment.dto.js'
import { PayDto } from './pay.dto.js'
import { PaymentsService } from './payments.service.js'

@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post()
  create(@Headers('idempotency-key') key: string | undefined, @Body() input: CreatePaymentDto) {
    if (!key || key.length > 100) throw new BadRequestException('Send an Idempotency-Key header of 1 to 100 characters')
    return this.payments.create(key, input)
  }

  @Get()
  list(@Query('orderId') orderId: unknown) {
    if (typeof orderId !== 'string' || !orderId) throw new BadRequestException('Send an orderId')
    return this.payments.listByOrder(orderId)
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.payments.get(id)
  }

  @Post(':id/pay')
  @HttpCode(200)
  // Keep the type as PayDto alone. A union hides the class from Nest, and then nothing is validated.
  async pay(@Param('id', ParseUUIDPipe) id: string, @Body() input: PayDto, @Req() request: IncomingMessage) {
    const result = await this.payments.pay(id, input?.fault)
    // The money is taken, but the customer never gets an answer.
    if (input?.fault === 'timeout') request.socket.destroy()
    return result
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@Param('id', ParseUUIDPipe) id: string) {
    return this.payments.cancel(id)
  }
}
