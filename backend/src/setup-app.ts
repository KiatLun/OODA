import { INestApplication, ValidationPipe } from '@nestjs/common'
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger'

export const API_PREFIX = 'api'
export const DOCS_PATH = `${API_PREFIX}/docs`

/** Settings shared by the running app and the integration tests. */
export function setupApp(app: INestApplication): void {
  app.setGlobalPrefix(API_PREFIX)
  app.enableShutdownHooks()
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })
  )

  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('OODA API')
      .setDescription('Graph of Entities, their Subordination and Capabilities')
      .setVersion('1.0')
      .build()
  )
  SwaggerModule.setup(DOCS_PATH, app, document)
}
