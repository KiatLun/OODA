import { Injectable, Logger, OnModuleInit } from '@nestjs/common'
import { NeogmaService } from '@neogma/nest'
import { BACKFILL_CATEGORY_KEYS, GRAPH_CONSTRAINTS } from './graph-constraints'

/** Applies the graph's uniqueness constraints and key backfill when the app starts. */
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
    try {
      await queryRunner.run(BACKFILL_CATEGORY_KEYS)
    } catch (error) {
      // Two categories differing only in case were loaded by hand. Don't stop
      // the app; they need merging manually.
      this.logger.error(
        `Could not give every Capability Category a case-insensitive key: ${error.message}`
      )
    }
  }
}
