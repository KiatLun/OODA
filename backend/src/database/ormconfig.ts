import 'dotenv/config'
import { SnakeNamingStrategy } from 'typeorm-naming-strategies'
import { join } from 'path'
import { DataSourceOptions } from 'typeorm'

export const base: DataSourceOptions = {
  type: 'postgres',
  host: process.env.POSTGRES_HOST,
  port: +process.env.POSTGRES_PORT,
  username: process.env.POSTGRES_USER,
  password: process.env.POSTGRES_PASSWORD,
  database: process.env.POSTGRES_DATABASE,
  // https://docs.nestjs.com/techniques/database#auto-load-entities
  synchronize: false, // do not automatically sync entities
  extra: {
    max: process.env.DB_MAX_POOL,
    idleTimeoutMillis: 10 * 60 * 1000,
    keepAlive: true,
  },
  namingStrategy: new SnakeNamingStrategy(),
  logging: true,
  entities: [join(__dirname, 'entities', '*.entity{.js,.ts}')],
  migrationsRun: false,
  migrations: [join(__dirname, 'migrations', '*{.js,.ts}')],
}
