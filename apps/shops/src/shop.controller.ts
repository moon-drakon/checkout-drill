import {
  BadRequestException,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  type RawBodyRequest,
  Req,
} from '@nestjs/common'
import type { IncomingMessage } from 'node:http'
import { Shop } from './shop.js'

@Controller()
export class ShopController {
  constructor(private readonly shop: Shop) {}

  @Post('orders')
  createOrder() {
    return this.shop.createOrder()
  }

  @Get('orders/:id')
  getOrder(@Param('id', ParseUUIDPipe) id: string) {
    return this.shop.getOrder(id)
  }

  @Post('orders/:id/checkout')
  @HttpCode(200)
  checkout(@Param('id', ParseUUIDPipe) id: string) {
    return this.shop.checkout(id)
  }

  @Post('webhook')
  @HttpCode(200)
  async webhook(@Req() request: RawBodyRequest<IncomingMessage>, @Headers('x-drill-signature') signature = '') {
    if (!request.rawBody?.length) throw new BadRequestException('Send a JSON body')
    await this.shop.webhook(request.rawBody.toString('utf8'), signature)
    return { received: true }
  }

  @Get('return')
  returnPage(@Query('orderId', ParseUUIDPipe) orderId: string, @Query('status') status: string) {
    return this.shop.returnPage(orderId, status)
  }
}
