import { Inject, Injectable } from '@nestjs/common'
import { getModelToken, ModelOf, NeogmaService } from '@neogma/nest'
import {
  compareSequentialIds,
  createWithNextIdCypher,
  retryOnWriteConflict,
} from '../database/next-id'
import { Entity } from './entity'
import { ENTITY_ID_PREFIX, ENTITY_LABEL, EntityNode } from './entity.node'

type EntityModel = ModelOf<typeof EntityNode>

const CREATE_ENTITY = createWithNextIdCypher(ENTITY_LABEL, 'entityId', ENTITY_ID_PREFIX)

/** Reads and writes Entities. The only place that knows how they are stored. */
@Injectable()
export class EntityRepository {
  constructor(
    @Inject(getModelToken(EntityNode)) private readonly entityModel: EntityModel,
    private readonly neogmaService: NeogmaService
  ) {}

  async create(name: string): Promise<Entity> {
    return retryOnWriteConflict(async () => {
      const result = await this.neogmaService.neogma.queryRunner.run(CREATE_ENTITY, {
        props: { name },
      })
      return toEntity(result.records[0].get('n').properties)
    })
  }

  async findById(entityId: string): Promise<Entity | null> {
    const found = await this.entityModel.findOne({ where: { entityId }, plain: true })
    return found ? toEntity(found) : null
  }

  async findAll(): Promise<Entity[]> {
    const found = await this.entityModel.findMany({ plain: true })
    return found.map(toEntity).sort((a, b) => compareSequentialIds(a.entityId, b.entityId))
  }

  /** Returns the renamed Entity, or null if it doesn't exist. */
  async rename(entityId: string, name: string): Promise<Entity | null> {
    const [updated] = await this.entityModel.update({ name }, { where: { entityId }, return: true })
    return updated.length ? toEntity(updated[0]) : null
  }

  /** Deletes the Entity and all its relationships. Returns false if it didn't exist. */
  async delete(entityId: string): Promise<boolean> {
    return retryOnWriteConflict(async () => {
      const deleted = await this.entityModel.delete({ where: { entityId }, detach: true })
      return deleted > 0
    })
  }
}

function toEntity(props: { entityId: string; name: string }): Entity {
  return { entityId: props.entityId, name: props.name }
}
