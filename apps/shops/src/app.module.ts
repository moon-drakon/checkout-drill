import { type DynamicModule, Module } from '@nestjs/common'
import { CONFIG, type ShopConfig } from './config.js'
import { GatewayClient } from './gateway.client.js'
import { NaiveShop } from './naive.shop.js'
import { SafeShop } from './safe.shop.js'
import { ShopController } from './shop.controller.js'
import { Shop } from './shop.js'

@Module({})
export class AppModule {
  static register(config: ShopConfig): DynamicModule {
    return {
      module: AppModule,
      controllers: [ShopController],
      providers: [
        { provide: CONFIG, useValue: config },
        GatewayClient,
        { provide: Shop, useClass: config.shop === 'naive' ? NaiveShop : SafeShop },
      ],
    }
  }
}
