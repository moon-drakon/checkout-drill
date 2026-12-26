import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { AppModule } from './app.module.js'
import { loadConfig } from './config.js'

const config = loadConfig(process.env)
// The signature covers the exact bytes of the webhook, so keep the raw body.
const app = await NestFactory.create(AppModule.register(config), { rawBody: true })
app.enableShutdownHooks()
await app.listen(config.port, '127.0.0.1')
console.log(`The ${config.shop} shop: ${config.url}`)
