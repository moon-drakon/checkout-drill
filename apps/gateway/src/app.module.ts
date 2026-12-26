import { type DynamicModule, Module, ValidationPipe } from '@nestjs/common'
import { APP_PIPE } from '@nestjs/core'
import { CONFIG, type GatewayConfig } from './config.js'
import { Database } from './database.js'
import { PaymentsController } from './payments.controller.js'
import { PaymentsService } from './payments.service.js'
import { WebhooksService } from './webhooks.service.js'

@Module({})
export class AppModule {
  static register(config: GatewayConfig): DynamicModule {
    return {
      module: AppModule,
      controllers: [PaymentsController],
      providers: [
        { provide: CONFIG, useValue: config },
        // Unknown fields are rejected, so a typing mistake does not pass silently.
        { provide: APP_PIPE, useValue: new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }) },
        Database,
        WebhooksService,
        PaymentsService,
      ],
    }
  }
}
