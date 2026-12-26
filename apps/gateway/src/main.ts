import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { AppModule } from './app.module.js'
import { loadConfig } from './config.js'

const config = loadConfig(process.env)
const app = await NestFactory.create(AppModule.register(config))
app.enableShutdownHooks()
// The fake gateway has no login, so it listens on this computer only.
await app.listen(config.port, '127.0.0.1')
console.log(`Fake gateway: http://127.0.0.1:${config.port}`)
