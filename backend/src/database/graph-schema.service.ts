import { Injectable, Logger, OnModuleInit } from '@nestjs/common'
import { NeogmaService } from '@neogma/nest'
import { GRAPH_CONSTRAINTS } from './graph-constraints'

/** Applies the graph's uniqueness constraints when the app starts. */
@Injectable()
export class GraphSchemaService implements OnModuleInit {
  private readonly logger = new Logger(GraphSchemaService.name)

  constructor(private readonly neogmaService: NeogmaService) {}

  async onModuleInit(): Promise<void> {
    const { queryRunner } = this.neogmaService.neogma
    for (const statement of GRAPH_CONSTRAINTS) {
      await queryRunner.run(statement)
    }
    this.logger.log(`Ensured ${GRAPH_CONSTRAINTS.length} graph constraints`)
  }
}
