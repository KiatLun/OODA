import { Injectable, NotFoundException } from '@nestjs/common'
import { Entity } from './entity'
import { EntityRepository } from './entity.repository'

@Injectable()
export class EntitiesService {
  constructor(private readonly repository: EntityRepository) {}

  create(name: string): Promise<Entity> {
    return this.repository.create(name)
  }

  findAll(): Promise<Entity[]> {
    return this.repository.findAll()
  }

  async findById(entityId: string): Promise<Entity> {
    return orNotFound(entityId, await this.repository.findById(entityId))
  }

  async rename(entityId: string, name: string): Promise<Entity> {
    return orNotFound(entityId, await this.repository.rename(entityId, name))
  }

  async delete(entityId: string): Promise<void> {
    if (!(await this.repository.delete(entityId))) throw notFound(entityId)
  }
}

function notFound(entityId: string): NotFoundException {
  return new NotFoundException(`Entity ${entityId} not found`)
}

function orNotFound(entityId: string, entity: Entity | null): Entity {
  if (!entity) throw notFound(entityId)
  return entity
}
