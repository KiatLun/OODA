import { ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { Entity } from '../entities/entity'
import { Subordinate } from './subordinate'
import { SubordinationRepository } from './subordination.repository'

@Injectable()
export class SubordinationService {
  constructor(private readonly repository: SubordinationRepository) {}

  async setSuperior(entityId: string, superiorId: string): Promise<Entity[]> {
    const result = await this.repository.setSuperior(entityId, superiorId)
    switch (result.outcome) {
      case 'entity-not-found':
        throw entityNotFound(entityId)
      case 'superior-not-found':
        throw new NotFoundException(`Superior Entity ${superiorId} not found`)
      case 'would-create-loop':
        throw new ConflictException(
          entityId === superiorId
            ? `Entity ${entityId} cannot be subordinate to itself`
            : `Entity ${superiorId} is below ${entityId}, so ${entityId} cannot be placed under it`
        )
    }
    return this.chainOfCommand(entityId)
  }

  async clearSuperior(entityId: string): Promise<void> {
    if (!(await this.repository.clearSuperior(entityId))) throw entityNotFound(entityId)
  }

  async chainOfCommand(entityId: string): Promise<Entity[]> {
    const chain = await this.repository.chainOfCommand(entityId)
    if (!chain) throw entityNotFound(entityId)
    return chain
  }

  async subordinates(entityId: string, scope: 'direct' | 'all'): Promise<Subordinate[]> {
    const subordinates = await this.repository.subordinates(entityId, scope)
    if (!subordinates) throw entityNotFound(entityId)
    return subordinates
  }
}

function entityNotFound(entityId: string): NotFoundException {
  return new NotFoundException(`Entity ${entityId} not found`)
}
