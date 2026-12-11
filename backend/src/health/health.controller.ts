import { Controller, Get, ServiceUnavailableException } from '@nestjs/common'
import { ApiOkResponse, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger'
import { NeogmaService } from '@neogma/nest'

export interface HealthStatus {
  status: 'ok'
  neo4j: 'up'
}

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(private readonly neogmaService: NeogmaService) {}

  @Get()
  @ApiOkResponse({ description: 'The API is running and Neo4j is reachable.' })
  @ApiServiceUnavailableResponse({ description: 'Neo4j is not reachable.' })
  async check(): Promise<HealthStatus> {
    try {
      await this.neogmaService.neogma.verifyConnectivity()
    } catch {
      throw new ServiceUnavailableException({ status: 'error', neo4j: 'down' })
    }
    return { status: 'ok', neo4j: 'up' }
  }
}
