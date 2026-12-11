import { ConfigService } from '@nestjs/config'

export interface Neo4jConnection {
  url: string
  username: string
  password: string
}

export function neo4jConnectionFrom(config: ConfigService): Neo4jConnection {
  return {
    url: config.getOrThrow<string>('NEO4J_URL'),
    username: config.getOrThrow<string>('NEO4J_USERNAME'),
    password: config.getOrThrow<string>('NEO4J_PASSWORD'),
  }
}
